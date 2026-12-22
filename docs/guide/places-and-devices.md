# Sites, racks and devices

Rackpath models where things are as a tree:

```
Project
└── Site (a home, an office, a campus), with its IP block
    ├── Devices: every device at the site, in a rack or not
    └── Building
        ├── Racks ─ devices at U positions, shelves, zero-U side mounts
        └── Floors and rooms (optional: only if you need them)
```

A device belongs to a **site**. Putting it in a rack is extra detail you
add where it helps: most devices (access points, desktops, printers,
cameras) never need one.

## Sites

Open **Sites** → **Add site** and give it a name (`Main office`). Optionally
give it an **IP block**, the addresses the site uses (`10.10.0.0/16`); the
blocks of one project's sites can't overlap.

A site's page has three tabs:

- **Devices** lists every device at the site with its type, IP address,
  rack and status. Search by name, IP, hostname or MAC, or filter by type.
- **Buildings and racks** lists its buildings. Add one when you want to
  draw racks.
- **Network** shows its subnets (see below).

### A site's network

The **Network** tab lists the site's subnets: every prefix inside its IP
block (and any tied to one of its buildings), each with its VLAN, how much
of it is in use and how many devices have an address in it.

**Add a VLAN** asks for the VLAN number and a name, and fills in the subnet
from the site's block, numbered by the VLAN: with `10.10.0.0/16`, VLAN 20
is `10.10.20.0/24`. Change it if a VLAN doesn't follow that pattern (and
type it for VLAN numbers above 255, which don't fit). The VLAN itself is the
project's: VLAN 20 added at a second site reuses it, with that site's
subnet.

Click a subnet to open it:

- **Devices**: every device with an address in it.
- **Address map**: one square per address, with its DHCP pools and
  reserved ranges, and the free addresses. **Next free address** picks one
  to set as a static address on a new switch or server.
- **Addresses** and **Details and ranges** (gateway, DNS, discovery).

**Add device** on a site's page adds a device to that site. On the
**Devices** page, a device's **Site** column shows where it is; with
several sites you can filter by site. A project with only one site puts
new devices there by itself, also the ones an integration brings in.

## Buildings

**Add building** on a site's page (name, e.g. `House`; the short code is
filled in for you). A building opens on its **Racks**: they stand side by
side, at one scale. Next to it:

- **Not in a rack** lists devices placed in the building but not in a rack.
- **Floors and rooms** is optional: use it for a building with several
  floors, or to draw rooms on a floor plan.

A building's details (address, site contact, internet circuits) are under
**Edit** → *More details*. To move a building to another site, edit it and
choose the site; its devices go with it.

Breadcrumbs read *Sites / site / building / rack*, and show names rather
than codes.

## Floors and rooms

A new building gets floor `0`, and every floor gets a `DEFAULT` room, so you
can place devices before drawing anything. Add more floors on the
building's **Floors and rooms** tab (code, name, level: 0 is ground,
negative is below).

### Floor plans (optional)

You don't need a floor plan for anything: racks and devices work without
one. A floor opens on its racks; the plan is on the **Floor plan** tab.

1. Open a floor → **Floor plan** tab → **Upload plan** (PNG, JPEG or WebP).
2. Set **Plan scale (pixels per metre)** on the floor so racks are drawn to
   size.
3. Draw **rooms** as outlines on the plan and give each a code (`MDF`,
   `IDF2`, `OFFICE-12`).
4. Drag **racks** and **floor devices** onto the plan; rotate racks to match
   the room.

## Racks side by side

Rooms, floors and one-floor buildings show their racks **side by side**,
the way they stand, at one scale and standing on the floor (a 24U rack is
shorter than a 42U one):

- **Rows:** give racks a **Row** (`A`, `B`…) and a **Position in the row**
  (1 is leftmost, seen from the front) when adding or editing them. Each row
  is drawn left to right; racks without a row come last, by code.
- **Front / Back** switches every rack at once. From the back a row is seen
  from the other aisle, so its order is mirrored.
- **Click a free U** in any rack to add a device, or bring in one that's at
  the site but not in a rack yet. **Click a device** to see it.
- **Drag a device** from one rack to another.
- **Drag a rack's name** onto another rack to move it there in the row; the
  row is renumbered for you, and dropping onto a rack in another row moves
  it to that row.

## Racks

**Add rack** (height in U, default 42; the code is suggested). Record its
**type** (two-post or four-post open frame, enclosed cabinet, wall-mount
cabinet, wall-mount bracket, or other), its width and depth, and its
**manufacturer** and **model** for tracking. The rack page shows the
**front and back**, drawn to scale:

- **Click a free U** to add a new device there, or to bring in one that's
  at the site but not in a rack yet; **drag** a device to move it.
- Positions go in **half-U** steps. A device can be full depth or front/back
  only, full width or a left/right half.
- **Zero-U** devices (vertical PDUs, cable managers) mount on the sides.
- **Shelves** (the *Shelf / tray* type) hold devices that don't mount on
  rails: mini PCs, small switches, a NAS box. Mount the shelf in the rack,
  then click it and use **Add on shelf** or **Bring one in**. What's
  on a shelf is drawn side by side inside it (three mini PCs share the 1U),
  and you drag them to match the order they stand in.
- **Ports** are drawn where they are on the device: network ports, fibre
  cages and power sockets. A port is in use, free, or (on a patch panel) has
  no wire behind it. **Colour by: VLAN** shows VLANs instead.
- From the back you see the backs of devices. One with its ports on the other
  side says so: *ports on the front*.
- **Turn around**, in a device's panel, is for a device mounted backwards. It
  keeps its place and its cables.
- **Find in this rack** highlights devices and ports by name; the buttons
  above the drawing zoom in and out, and **Fit** shows the whole width.
- With the keyboard: Tab to a device or its first port, the arrow keys go from
  port to port, Enter opens one and Escape closes it.
- **Click a port** to see where its cable goes, connect or unplug it, or plug
  in an end device (see [Cabling](cabling.md#seeing-cables-in-the-rack)).
- The **patching view** lists every port in the rack with both cables, its
  VLANs and where the chain ends (see [Cabling](cabling.md)).
- The **power** tab sums the load per feed (see
  [Templates and power](templates-and-power.md)).

## Devices

Add devices from a site, a rack, or **Devices** → **Add device**:

- **Name** and **type** come first: the name is what people know a device
  by, and it's shown everywhere, with the short **code** (`SW01`) in small
  print next to it. Types are listed alphabetically, with Server picked to
  start with.
- **Site**: where it is (asked when the project has more than one).
- **Template (optional)** brings the model's ports, power and size; see
  [Templates](templates-and-power.md).
- The code is filled in from the type; hostname, MAC, serial number, asset
  tag, firmware, purchase and warranty dates, the responsible person and
  notes are yours to fill in.
- **Tags** (set up in project settings) group devices across sites.

**Edit** on a device's page shows its name, type, **IP address** and status;
change the IP there to move its address. Make and model, serial number,
MAC, dates and notes are under *More details*.

To put a device in a rack, use **Put it in a rack** on its page or in the
Devices list, or click a free U on the rack. **Move** takes it to another
rack, into a building without a rack, or back to just the site.

## Deleting

Deleting a building, room, rack or shelf that still holds devices asks what
to do with them: **keep them** (they stay at the site, outside any rack;
their cables are removed) or **delete them too**. You type the code to
confirm. Deleting a device keeps its IP addresses, unlinked, and takes you
back to the page you came from (the rack, say). A site can be deleted once
it has no buildings or devices left.
