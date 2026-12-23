# Ready-made UniFi layouts: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** real UniFi rack models as built-in templates, found by name and used by imports.
**Architecture:** a pure table in `domain/unifi_models.rs`, seeded with the other built-ins; lookup by code; one helper gives an empty device its layout. No schema change.
**Tech stack:** Rust/axum/sqlx, React/TypeScript.
**Spec:** `docs/superpowers/specs/2026-12-22-ready-made-unifi-layouts-design.md`

## Global constraints
- CLAUDE.md checks before pushing; audit entry in the same transaction; no maker's pictures; made-up examples only.

## Review focus
- Model written oddly ("usw pro 24", trailing `-EU`): recognised; "USW-24" never taken for "US-24".
- Second sync of an imported device: no duplicate ports, no endless "updated".
- Device with ports, a template or a rack space: untouched by an import.
- Suggested layout on a device whose ports have cables: joined by name, cables kept.
- A 2U model on a device recorded as 1U: clear message, nothing lost.

### Task 1: Connectors and models
**Files:** `api-rs/src/domain/media.rs`, `api-rs/src/domain/unifi_models.rs` (new), `domain/mod.rs`, `routes/templates.rs` (`builtins()`), `api-rs/tests/library.rs`
**Produces:** `unifi_models::models() -> &'static [Model]`, `find(&str) -> Option<&'static Model>`, `Model { sku, name, device_type, .. }`, `key() -> String`, `template() -> Value`
- [ ] Tests: C5/C6, USB-C, USP Connect pair up (USP only with USP); every model's blocks fit and don't overlap; codes unique; port count and highest number per model; find() cases above; every built-in seeds and is served
- [ ] Implement; commit

### Task 2: Imports and suggestion
**Files:** `imports/unifi.rs`, `imports/apply.rs`, `routes/templates.rs` (`use_model(conn, device_id) -> AppResult<Option<usize>>`), `routes/devices.rs` (`suggested_layout: {id, name} | null` on one device), `api-rs/tests/integrations.rs`, `tests/library.rs`
- [ ] Tests: new import gets ports, type and readable model; second sync changes nothing; adopted device with ports untouched and gets the suggestion
- [ ] Implement; commit

### Task 3: Web
**Files:** `web/src/pages/devices/ModelPicker.tsx` (new) with pure `modelSearch.ts`, `DeviceForm.tsx`, `Devices.tsx`, `LayoutEditor.tsx`, `Templates.tsx`, `layoutModel.ts`, `web/test/modelSearch.test.ts`, `web/e2e/models.mjs`, guide
- [ ] Tests: search ranks "pro max 24"; pick by keyboard sets type; suggestion opens the filled-in editor and saves
- [ ] Implement; look at screenshots against the reference photos; commit

### Task 4: All checks, one fresh review, one fix pass, push
