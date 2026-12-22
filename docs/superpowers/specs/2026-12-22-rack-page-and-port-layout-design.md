# Rack page and port layout: design

Status: waiting for approval. Nothing here is built.

## What this is for

The rack page should look like the rack. You should be able to see which
ports are used, point at one to see where its cable goes, and set how a
device's ports and power are laid out without knowing about templates.
Rackpath only documents the network. Nothing here logs in to a device.

## What you'll see

**The rack**
- Devices are drawn to scale, front and back, with ports where the layout puts
  them: RJ45 with clip and gold contacts, fibre cages, power sockets.
- The other side of a device is drawn too. If it has no ports there, it says
  "ports on the front" or "ports on the back".
- Power ports and power cords are included. They're left out today.
- Devices on a shelf show their ports in a small row.
- Port colours: in use, free, no wire behind it (a panel port with nothing on
  its back). A switch changes this to colour by VLAN. No orange "half done"
  state: it was considered and dropped.

**Cables**
- Hidden until you point at a port or select a device. A button shows all.
- A cable that goes to the other side of the rack runs to the edge with a
  "front" or "back" tag. One that leaves the rack is tagged with the name of
  the device it goes to.
- Clicking a port lists every step to the far end, and offers Connect a cable
  and Unplug. Plugging in an end device and "Seen on this port" stay.

**Devices**
- Clicking a device lists its ports and cables, with Edit port layout, Turn
  around and Move.
- Turn around is for a device mounted backwards. It keeps its place and cables.
- Search, zoom, drag to move and click a free space to add all work here.

**Edit port layout**
- Opens from the device. Front and back are shown together.
- Add blocks of network, fibre or power ports. Drag a block along or to the
  other side, or use the buttons. Choose how many, one row or two, front or back.
- "More options" holds numbering order, first number, connector and speed.
- Start from a common layout (Rackpath's built-in templates and your own).
- If several devices share the model, choose all of them or just this one.
- Before saving, it lists any ports and cables that would be removed.
- Undo works while editing.

## Rules

1. **Moving a block never renumbers its ports.** Today, a block dragged past
   another with the same prefix can swap numbers with it, and cables follow the
   number, so they'd be recorded on the wrong port.
2. A device with no template can be edited too. The editor starts from its
   present ports, and saving makes a template for it.
3. Built-in templates never change. Editing a device that uses one makes your
   own copy, and moves the devices you chose to the copy.
4. A device with no saved layout is drawn with a sensible automatic one.
5. Nothing is unplugged without a list and a confirmation.
6. Saving is refused if someone else changed the layout since you opened it.

## Approaches considered

- **Where port positions live.** Picked: work them out from the template when
  the rack loads, so there's one copy of the truth. Storing a position on every
  port would need every device rewritten on each change.
- **Drawing.** Picked: one SVG drawing per rack, because cables must cross
  between devices. Drawing each device as HTML, as now, can't do that well.
- **The editor.** Picked: a new simple editor. The current designer stays under
  Templates for detailed work. Adding all this to it would keep it complicated.

## How it differs from the mockup

- A row has 48 positions, the way templates already work. A 48-port switch
  fills a bit over half the width, so ports are slightly smaller until you
  zoom in, and there's no small gap after every six ports unless you make
  separate blocks.
- A block in two rows needs an even number of ports.
- Undo doesn't reach back past Save or Unplug. Those ask first instead.

## Not in this work

Real brand models, importing the NetBox device library, pictures of devices,
the site list and IP page changes, and finding devices automatically.

## Done means

- Every state above works with a mouse, with the keyboard and at phone width.
- A 42U rack with five 48-port switches and four 48-port panels responds to
  pointing without visible lag.
- Existing racks, cables and templates are unchanged after updating.
