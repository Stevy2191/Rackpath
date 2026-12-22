# Rack Page and Port Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw racks realistically with ports where they really are, show cables on demand, and let people edit a device's port layout from the rack.

**Architecture:** The server works out each port's grid position from the device's template, or an automatic layout, and returns it with the rack's ports. The web app draws one SVG per rack from pure geometry and cable functions. A new `/api/devices/{id}/layout` endpoint reads and saves a device's layout by creating or updating a template and reusing `sync_device`.

**Tech Stack:** Rust (axum, sqlx, SQLite), React 18, TypeScript, Vite, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-22-rack-page-and-port-layout-design.md`. Port drawings: `docs/superpowers/specs/2026-12-22-port-artwork.svg`.

## Global Constraints

- Schema changes go in a new migration in the same commit. The next number is `0020`. Never edit an existing migration. SQLite has no `ADD COLUMN IF NOT EXISTS`; use plain `ADD COLUMN`, as `0005` does. Test it on an existing database.
- Before each push: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `cargo audit`, and `npm run build` in `web/`.
- SQL is literal with bound parameters, or `QueryBuilder`. Every data change writes `audit::record` in the same transaction.
- The screen says "Front" and "Back". The API and database keep `front` and `rear`.
- Hit areas for buttons are at least 44px at phone width. Colour is never the only sign of a port's state; the accessible name says it too.
- Test data uses made-up names and addresses only.
- Work on `claude/pensive-bardeen-47n7ht`. No pull request unless asked.

## Review Focus

1. Two blocks swapped left to right: every cable stays on the same port number, and custom port names stay with their port. (Tasks 1, 7)
2. A device whose ports were all added by hand, with odd names such as `GE-0` or `MGMT`: it's drawn, can be edited, and loses nothing on an unchanged save. (Tasks 2, 4)
3. More ports than fit the face: the rest are listed as "not drawn", never dropped silently. (Tasks 2, 6)
4. A front-mounted and a rear-mounted device at the same U: each side shows the device mounted there, not the back of the other. (Task 5)
5. A dragged device that was turned around stays turned around. (Task 3)

## Files

| File | Job |
|---|---|
| `api-rs/migrations/0020_port_layout.sql` | `start_fixed`, `rack_reversed` |
| `api-rs/src/domain/templates.rs` | numbering rule, `suggest` |
| `api-rs/src/routes/layouts.rs` (new) | positions for listings, layout GET and PUT |
| `api-rs/src/routes/{templates,ports,devices,mod}.rs` | wiring |
| `web/src/pages/places/rack/geometry.ts` (new) | where everything is drawn; pure |
| `web/src/pages/places/rack/cables.ts` (new) | port state, cable list, cable paths; pure |
| `web/src/pages/places/rack/PortArt.tsx` (new) | SVG symbols |
| `web/src/pages/places/rack/RackView.tsx` (new) | the drawing and its pointer and keyboard handling |
| `web/src/pages/places/rack/RackSide.tsx` (new) | side panel for a port or a device |
| `web/src/pages/places/rack/layoutModel.ts` (new) | editor changes; pure |
| `web/src/pages/places/rack/LayoutEditor.tsx` (new) | the editor |
| `web/src/pages/places/Rack.tsx` | uses the above on the rack page; `Elevation` stays for rack rows |
| `web/src/pages/places/Faceplate.tsx` | removed in Task 6 |
| `web/test/*.test.ts` (new) | unit tests with Node's own runner |

---

## Stage A: the rack page

### Task 1: Numbers stay with their block

**Files:** Create `api-rs/migrations/0020_port_layout.sql`. Modify `api-rs/src/domain/templates.rs`, `api-rs/src/routes/templates.rs`, `web/src/types.ts`. Test in `domain/templates.rs` and `api-rs/tests/library.rs`.

**Interfaces — produces:** `Group.start_fixed: bool`; `GroupIn.start_fixed: bool` (serde default `false`); `PortGroup.start_fixed?: boolean`; columns `template_port_groups.start_fixed` and `devices.rack_reversed`.

- [ ] **Step 1: Migration**

```sql
-- Port layouts: a block can keep its own first number wherever it sits, and
-- a device can be mounted backwards. (SQLite: no ADD COLUMN IF NOT EXISTS;
-- sqlx runs each migration once.)
ALTER TABLE template_port_groups ADD COLUMN start_fixed INTEGER NOT NULL DEFAULT 0 CHECK (start_fixed IN (0, 1));
ALTER TABLE devices ADD COLUMN rack_reversed INTEGER NOT NULL DEFAULT 0 CHECK (rack_reversed IN (0, 1));
```

- [ ] **Step 2: Failing unit test** in `domain/templates.rs`, using the module's `group` helper (add `start_fixed: false` to it)

```rust
#[test]
fn a_fixed_start_keeps_numbers_when_blocks_swap() {
    let mut a = group(Face::Front, 0, 20, 2, 12, "");
    a.start_fixed = true; // 1 to 24, now on the right
    let mut b = group(Face::Front, 0, 0, 2, 12, "");
    b.start = 25;
    b.start_fixed = true;
    let p = generate(&[a, b], &[], grid_for(Some(2))).unwrap();
    let at = |code: &str| p.iter().find(|x| x.code == code).unwrap().col;
    assert_eq!((at("1"), at("25")), (20, 0));
}
```

- [ ] **Step 3:** Run `cargo test a_fixed_start`. Expected: compile error, no field `start_fixed`.
- [ ] **Step 4:** In `generate`, when `g.start_fixed` is set, put the prefix's counter to `g.start` before numbering the block. Unfixed blocks behave exactly as before. Carry the field through `GroupIn`, `prepare`, `store` and `load_input`.
- [ ] **Step 5:** API test `fixed_start_survives_save_and_copy` in `library.rs`: create a template with the two blocks above, `GET` it, duplicate it, and assert `start_fixed == true` and identical `ports` in both.
- [ ] **Step 6:** Upgrade check: build `main`'s server, start it on an empty data directory, create a device from `switch-48`, stop it, then start this branch's server on the same directory. Expected: it starts, and that template's port codes are unchanged.
- [ ] **Step 7:** Run the four cargo checks, then commit `Port blocks can keep their own numbers`.

### Task 2: Every port knows where it is

**Files:** Create `api-rs/src/routes/layouts.rs`. Modify `domain/templates.rs`, `routes/ports.rs`, `routes/mod.rs`, `web/src/types.ts`. Test in `domain/templates.rs` and `api-rs/tests/library.rs`.

**Interfaces — consumes:** Task 1. **Produces:**

```rust
// domain/templates.rs
pub struct LoosePort { pub code: String, pub face: Face, pub power: bool, pub passive: bool, pub kind: String }
pub struct Suggestion { pub groups: Vec<Group>, pub kinds: Vec<usize>, pub overrides: Vec<(usize, String)>, pub left_out: Vec<String> }
/// `kinds[i]` is the index in `ports` whose attributes group i takes.
pub fn suggest(ports: &[LoosePort], taken: &[Group], grid: Grid) -> Suggestion;
// routes/layouts.rs
pub async fn positions(conn: &mut SqliteConnection, rows: &[PortRow]) -> AppResult<HashMap<i64, (u16, u16)>>;
```

`ListedPort` (Rust and TypeScript) gains `grid_row: number | null` and `grid_col: number | null`.

**Rules for `suggest`:** input is in `sort_order`. Split it wherever `face` or `kind` changes; `kind` is the caller's joined key of connector, medium, role, requires_permanent, fiber_mode and outlet_group. A run of passive ports up to 24 goes in one row. Any other run over 8 goes in two rows, odd above even; an odd last port becomes a block of one. Data blocks fill from column 0 with one empty column between blocks. Power blocks fill from column 47 leftwards, one row. Skip cells in `taken`. Split a run that has no wide enough gap. Codes that end in consecutive numbers use prefix and a fixed start; any other code gets an override. What doesn't fit goes in `left_out`.

- [ ] **Step 1: Failing unit tests**
  - `suggest_places_a_plain_switch`: codes `1..=24` plus power `PSU1` on the rear give a 2×12 block at (0,0) and a rear 1×1 block at (0,47).
  - `suggest_keeps_odd_names`: `GE-0`, `MGMT`, `WAN` run through `generate` give exactly those three codes.
  - `suggest_handles_an_odd_count`: 9 ports give blocks of 8 and 1, with codes `1..=9`.
  - `suggest_reports_what_does_not_fit`: 120 ports on a 1U front give 96 placed and 24 in `left_out`.
  - `suggest_avoids_taken_cells`: with 2×12 taken at (0,0), a new port lands at column 13.
- [ ] **Step 2:** Run `cargo test suggest_`. Expected: compile error.
- [ ] **Step 3:** Implement `suggest`. Every result must pass `generate`; assert that in each test.
- [ ] **Step 4: Failing API tests** in `library.rs`
  - `rack_ports_have_positions`: in a rack with a `switch-48` device, port `2` has row 1 and column 0, `X1` has column 26, and `PSU1` has row 0 and column 44.
  - `hand_added_ports_have_positions`: a device with eight bulk-added ports has eight different non-null positions.
- [ ] **Step 5:** Implement `positions`. Load each distinct template once with `load_prepared`; match `from_template` ports by code; pass the rest to `suggest` with the template's groups as `taken`. The grid is `grid_for(device height)`. Call it from `with_details`, so the rack and device listings both get it.
- [ ] **Step 6:** Run the four cargo checks, then commit `Port listings say where each port sits`.

### Task 3: Turn a device around

**Files:** Modify `api-rs/src/routes/devices.rs` (`DeviceRow`, `placement()`, `PlacementIn::Rack`, `resolve`, insert and update), `api-rs/src/hierarchy.rs:349` (reset to 0 when unplaced), `web/src/types.ts`. Test in `api-rs/tests/hierarchy.rs`.

**Interfaces — produces:** a rack placement has `reversed: boolean` in JSON. In `PlacementIn::Rack` it's `#[serde(default)] reversed: Option<bool>`; leaving it out keeps the present value.

- [ ] **Step 1: Failing test** `turning_a_device_around_keeps_its_place`: PATCH a racked device with the same placement and `"reversed": true`; `u`, `face` and `mount` are unchanged and `reversed` is true. PATCH `u` alone in the placement, without `reversed`: still true. Unplace it and put it back: false.
- [ ] **Step 2:** Run `cargo test turning_a_device`. Expected: FAIL (unknown field or missing value).
- [ ] **Step 3:** Implement. The existing device audit entry must include the change.
- [ ] **Step 4:** Check that moving a rack, and moving a device between projects (`api-rs/tests/moves.rs`), keep the value; add one assertion there.
- [ ] **Step 5:** Run the four cargo checks, then commit `Devices can be mounted backwards`.

### Task 4: Read and save a device's layout

**Files:** Modify `routes/layouts.rs`, `routes/templates.rs` (make `sync_device`, `store`, `DeviceImpact` `pub(crate)`), `routes/ports.rs` (`template_ports`), `routes/mod.rs`. Test: create `api-rs/tests/layouts.rs`.

**Interfaces — consumes:** Tasks 1 and 2. **Produces:**

```
GET /api/devices/{id}/layout ->
  { template: TemplateIn, grid: {rows, cols}, ports: Template["ports"], source: "template" | "builtin" | "none",
    version: number | null, mates: [{ id, name }], left_out: string[], can_edit: boolean }
PUT /api/devices/{id}/layout?dry_run=true|false
  { template: TemplateIn, scope: "model" | "device", version: number | null, confirm: boolean } ->
  200 { dry_run, needs_confirmation, devices: DeviceImpact[], template_id }
  409 { needs_confirmation: true, devices }        something is removed and confirm is false
  409 { error: "Someone else changed this layout. Reload to see it." }   version differs
```

`mates` are the devices in this project with the same `template_id`, including this one. Editing needs `Action::Write` on the project, because templates belong to it.

**What a save does**

| Now | Scope `model` | Scope `device` |
|---|---|---|
| Project template | Update it and sync every mate | Only one mate: update it. Otherwise make a new template and move this device to it |
| Built-in | Make a project copy, move and sync every mate | Make a project copy, move and sync this device |
| None | Make a template, adopt all this device's ports, sync | The same |

"Adopt" sets `from_template = 1` before `sync_device`, so cables stay with their ports. A new template's name is the one sent. If it's taken, add ` (<device name>)`, then ` 2`, ` 3` and so on; keep it within 80 characters. Each new template and each moved device gets an audit entry.

- [ ] **Step 1: Failing tests** in `layouts.rs`
  - `unchanged_save_loses_nothing`: hand-add `GE-0`, `MGMT` and eight numbered ports, one cabled. GET, then PUT the same template. `ports_removed` and `cables_removed` are empty; port ids and the cable id are the same afterwards.
  - `editing_a_builtin_makes_a_copy`: two devices from `switch-24`, one from `switch-48`; saving with scope `model` moves both to one new project template, and the built-in and the third device are untouched.
  - `one_device_only`: three mates, scope `device`; the other two keep their template and version.
  - `removing_a_cabled_port_needs_confirmation`: the dry run lists the port and cable and changes nothing; `confirm: false` gives 409; `confirm: true` removes them.
  - `stale_version_is_refused`: 409, and nothing changed.
  - `viewers_can_read_but_not_save`: GET gives 200 with `can_edit: false`; PUT gives 403.
  - `another_projects_device_is_hidden`: a user without access gets the same status as `GET /api/devices/{id}`.
- [ ] **Step 2:** Run `cargo test --test layouts`. Expected: FAIL with 404s.
- [ ] **Step 3:** Implement both routes in one transaction each; a dry run rolls back, as `templates::update` does.
- [ ] **Step 4:** Run the four cargo checks, then commit `Read and save a device's port layout`.

### Task 5: Geometry and cables, as pure functions

**Files:** Create `rack/geometry.ts`, `rack/cables.ts`, `web/test/geometry.test.ts`, `web/test/cables.test.ts`. Modify `web/package.json` (`"test": "node --test --experimental-strip-types test/*.test.ts"`), `web/tsconfig.json` (`allowImportingTsExtensions: true`) and `.github/workflows/web.yml` (run `npm test` after `npm ci`).

These files import types with `import type`, and each other with the `.ts` extension, so Node can run them directly.

**Interfaces — consumes:** `grid_row`, `grid_col`, `reversed`. **Produces:**

```ts
// geometry.ts, in drawing units
export const CELL = 26, NAME_W = 190, RAIL = 30, GUTTER = 90, U_H = 66, ROW_H = 31;
export const FACE_W = NAME_W + 48 * CELL + 20;
export type Side = 'front' | 'rear';
export interface Box { x: number; y: number; w: number; h: number }
export interface DrawnDevice { device: Device; box: Box; shows: Side; mountedHere: boolean; note: string | null }
export interface DrawnPort { port: ListedPort; box: Box; labelAbove: boolean; upsideDown: boolean }
export function facing(p: RackPlacement): Side;                      // the side its front is on
export function drawnDevices(rack: Rack, devices: Device[], ports: ListedPort[], view: Side): DrawnDevice[];
export function drawnPorts(d: DrawnDevice, ports: ListedPort[]): DrawnPort[];
export function notDrawn(ports: ListedPort[]): ListedPort[];
export function uAt(rack: Rack, y: number): number;
// cables.ts
export type PortUse = 'used' | 'free' | 'nowire';
export function portUse(p: ListedPort): PortUse;
export interface RackCable { id: number; kind: CableOnPort['kind']; a: number; b: number | null; farName: string }
export function rackCables(ports: ListedPort[]): RackCable[];        // one per connection; no permanent cables
export interface CablePath { id: number; d: string; tag: { x: number; y: number; text: string } | null }
export function cablePaths(cables: RackCable[], here: Map<number, Box>, all: Map<number, ListedPort>, width: number): CablePath[];
export function summary(p: ListedPort, all: Map<number, ListedPort>): string;
```

- [ ] **Step 1: Failing tests** for geometry
  - `facing`: `front` and `both` give front, `rear` gives rear, and `reversed` flips each.
  - A front-mounted device seen from the back shows its rear side and has `mountedHere: false`.
  - A front-mounted and a rear-mounted device at the same U: each view returns only the one mounted on that side.
  - `note` is `ports on the front` when the shown side has no data ports and the other has some, and null when neither has any.
  - A half-width device's box is half of `FACE_W`, and its ports stay inside it.
  - U1 is at the bottom for `bottom_up` and at the top for `top_down`; `uAt` is the inverse of the device's `y`.
  - In a two-row block, the top port has its label above and is upside down; the lower one has its label below.
- [ ] **Step 2: Failing tests** for cables
  - A cable between two ports in the rack appears once. A permanent cable never appears.
  - A far port on the other side of this rack gets the tag `back` or `front`; one outside the rack gets the device's name.
  - `portUse`: a passive port with `requires_permanent` and no rear cable is `nowire`; one with an attached device is `used`.
  - `summary` for a switch port patched to a panel whose rear goes to a wall outlet reads `Core switch 1 → Patch panel A 1 → Room 101 outlet A`.
- [ ] **Step 3:** Run `npm test`. Expected: FAIL, modules not found.
- [ ] **Step 4:** Implement. Cables leave a port vertically into the gap between devices, run to the nearer gutter, and get their own lane 5 units apart, wrapping after 12 lanes.
- [ ] **Step 5:** Run `npm test` and `npm run build`. Expected: PASS. Commit `Rack drawing and cable geometry`.

### Task 6: The new rack page

**Files:** Create `rack/PortArt.tsx`, `rack/RackView.tsx`, `rack/RackSide.tsx`. Modify `Rack.tsx`, `web/src/styles/app.css`, `web/e2e/cabling.mjs`. Delete `Faceplate.tsx`, moving `vlanColour` and `portName` to `cables.ts` and the attach and "seen" parts of `PortPanel` to `RackSide.tsx`; remove the unused port props from `Elevation`.

**Interfaces — consumes:** Tasks 2, 3, 5; `ConnectForm`, `freeSides`, `TraceView`, `DELETE /api/connections/{id}`. **Produces:**

```tsx
export function PortArt({ port, use, colour }: { port: ListedPort; use: PortUse; colour: string }): JSX.Element;
export function RackView(props: { rack: Rack; devices: Device[]; ports: ListedPort[]; view: Side; colour: 'use' | 'vlan'; cables: 'pointed' | 'all';
  selected: { device: number | null; port: number | null }; find: string; onPick(s: { device: number | null; port: number | null }): void;
  onPoint(p: ListedPort | null): void; onAdd?(u: number): void; onMove?(d: Device, u: number): void;
  onShelfReorder?(shelf: Device, ordered: Device[]): void }): JSX.Element;
```

Keep `data-device` on devices and `data-port` on ports for the tests; add `data-use` to ports.

- [ ] **Step 1:** Rewrite the existing faceplate test in `cabling.mjs` for the new page, and add failing tests:
  - Pointing at a cabled port shows one cable and its summary; moving away hides it. "All" shows every cable.
  - On Back, `SW20` is visible with "ports on the front".
  - Turn around moves `SW20`'s ports to Back, and they stay there after dragging it to another U and reloading.
  - Unplug asks first; cancel keeps the cable, confirm removes it.
  - A viewer sees no Unplug, Turn around or Connect button.
  - Tab reaches a port, Enter opens its panel, and Escape closes it. The port's accessible name says its state.
  - At 390px wide, the page itself doesn't scroll sideways; the drawing scrolls inside its own box.
- [ ] **Step 2:** Run `npm run build && E2E_ONLY=auth,places,cabling node e2e/run.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. Copy the symbols from the port artwork file; choose by connector: `SFP`, `QSFP` and fibre use `sf`, power uses `po`, passive copper uses `pj`, everything else `rj`. Stop filtering out power ports. Defaults: Front, colour by use, cables only when pointed at, zoom to fit. Keep `?view=patching` and `?view=power` working.
- [ ] **Step 4:** Pointing must not re-render every port. Memoise each device's drawing and draw lit cables in a separate layer. Add an e2e test that builds five `switch-48` and four `patch-panel-48` devices and asserts that a pointer move updates the summary within 100 ms.
- [ ] **Step 5:** `notDrawn` ports appear in the device panel as "Not drawn: …". Shelf items show up to 8 ports, then "+N". Zero-U strips keep their buttons; their ports are listed in the panel.
- [ ] **Step 6:** Run the full `node e2e/run.mjs`. Expected: `all N passed`. Look at front, back, "All" and phone-width screenshots in light and dark, with `SHOTS` set.
- [ ] **Step 7:** Update `docs/guide/cabling.md` and `docs/guide/places-and-devices.md` for the new page. Commit `Rack page: real ports, cables on demand, front and back`.

**Stage A can ship on its own here.** Stop and show the user before Stage B.

---

## Stage B: the port layout editor

### Task 7: Editor changes, as pure functions

**Files:** Create `rack/layoutModel.ts`, `web/test/layoutModel.test.ts`.

**Interfaces — consumes:** `PortGroup.start_fixed`, `TemplateIn`. **Produces:**

```ts
export interface Block { group: PortGroup; names: (string | null)[] }   // names: custom names by place in the block
export interface Draft { base: TemplateIn; blocks: Block[]; past: Block[][] }
export type NewKind = 'network' | 'fibre' | 'power';
export function open(t: TemplateIn, ports: Template['ports']): Draft;       // fixes every block's first number
export function toTemplate(d: Draft): TemplateIn;                           // rebuilds port_overrides in generation order
export function add(d: Draft, kind: NewKind, grid: Grid): Draft | null;    // null: no room
export function move(d: Draft, i: number, face: Side, row: number, col: number, grid: Grid): Draft;
export function resize(d: Draft, i: number, count: number, rows: 1 | 2, grid: Grid): Draft;
export function patch(d: Draft, i: number, ch: Partial<PortGroup>): Draft;
export function remove(d: Draft, i: number): Draft;
export function undo(d: Draft): Draft;
export function problem(d: Draft): string | null;
```

New blocks: network is RJ45, 8 ports, two rows, no prefix; fibre is SFP+, 2 ports, prefix `X`; power is C14, 1 port, prefix `PSU`, on the side that already has power, else the back. Each continues after the highest number with its prefix. `resize` in two rows rounds an odd count up. `move` keeps the block on the face. `past` holds 30 steps.

- [ ] **Step 1: Failing tests**
  - Swapping two blocks leaves each block's first number the same.
  - A custom name on a block's second port is still on that port after the block moves past another. Check it by comparing `toTemplate` with the generation order in `domain/templates.rs`: front before rear, then column, then row.
  - `toTemplate(open(t, ports))` keeps power figures, notes, elements and every group field.
  - `resize` to 7 in two rows gives 8. A block at column 40 grown to 12 columns moves to column 36.
  - `add` to a full front uses the back, and gives null when both are full.
  - `problem` returns `Two blocks overlap. Move one before you save.` and `Two ports are both called 5. Change a first number under More options.`
  - `undo` returns the previous blocks, and does nothing when there are none.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL. Implement, then run it again. Expected: PASS.
- [ ] **Step 3:** Commit `Port layout editor model`.

### Task 8: The editor

**Files:** Create `rack/LayoutEditor.tsx`. Modify `RackSide.tsx` (Edit port layout button), `routes.tsx` and `links.ts` (`/p/:pid/devices/:id/layout`), the device page's Ports tab (same button), `app.css`. Test: create `web/e2e/layout.mjs`, and add `layout` to the list in `web/e2e/run.mjs`.

**Interfaces — consumes:** Tasks 4, 6 (`PortArt`), 7. **Produces:** `link.layout(projectId, deviceId)`.

- [ ] **Step 1: Failing browser tests**
  - From a rack, open the editor on a `switch-24` device; drag the power block from Back to Front; save. Back on the rack, the power socket is on the front and every cable is still there.
  - Do the same with the Front and Back buttons only, using the keyboard.
  - Set the count to 20 on a switch with port 21 cabled: the warning names that port and its cable. Save asks first; cancel changes nothing.
  - With two devices of the model, "Just this one" leaves the other unchanged.
  - Overlapping blocks disable Save and show the message.
  - Leaving with unsaved changes asks first.
  - A viewer has no Edit port layout button.
- [ ] **Step 2:** Run `npm run build && E2E_ONLY=auth,places,layout node e2e/run.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement. The heading says "This only changes the picture and the port list. It never changes the device itself." "Start from a common layout" lists templates of the same device type and replaces the blocks as one undoable step. After each change wait 300 ms, then call the dry run to fill the warnings. Save sends `confirm: true` only after the person confirms the list. Show `left_out` ports as "Not drawn yet".
- [ ] **Step 4:** Run the full `node e2e/run.mjs`. Expected: `all N passed`. Look at desktop and phone-width screenshots in light and dark.
- [ ] **Step 5:** Update `docs/guide/templates-and-power.md`: editing from the rack, "all or just this one", and blocks keeping their numbers. Commit `Edit a device's port layout from the rack`.

### Task 9: Final check

- [ ] **Step 1:** Run all cargo checks, `npm test`, `npm run build`, the full browser tests and `mkdocs build --strict`. Record the results.
- [ ] **Step 2:** Repeat Task 1's upgrade check with a database from `main` that has racks, cables, a template in use and hand-added ports. Compare port codes and cable ends before and after. Expected: identical.
- [ ] **Step 3:** Go through the spec section by section against the running app and list anything missing. Push the branch and report. Don't open a pull request.
