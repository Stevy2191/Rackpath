# Ports and cabling

## Ports

A device's ports come from its [template](templates-and-power.md), or you
add them on the device page: one at a time or **in bulk** (e.g. 48 ports
numbered `01`–`48`, or `G1`–`G4`).

Each port records:

- its **connector** (RJ45, SFP, SFP+, SFP28, QSFP, LC, SC, MPO, …) and, for
  SFP/QSFP cages, the **transceiver** plugged in (1000BASE-T, 10GBASE-SR,
  …). A module must fit its cage;
- speed, PoE, the interface name on the device (`Gi1/0/24`) and a MAC;
- its **VLANs** (see [VLANs and Wi-Fi](vlans-and-wifi.md)).

### Active and passive ports

- **Active** ports belong to equipment: switch ports, NICs, router
  interfaces. They have one side.
- **Passive** ports pass a signal through: patch panel ports and wall
  outlets. They have a **front** (where patch cords go) and a **rear** (the
  permanent cable in the wall or ceiling).

## Cables

Add a cable from a port (or the rack's patching view): choose the other
end, the **cable type** (Cat6, OM4, OS2, DAC, …), and optionally length,
colour, label and notes.

- **Permanent cables** join the rears of passive ports (panel to outlet).
- **Patch cords** join fronts (or a front and an active port).
- One cable per port side.

Rackpath checks the cable can physically work:

- **Refused:** things that can't be joined, like RJ45 to LC, a fibre cable on
  a copper port, or a QSFP DAC in an SFP+ port.
- **Accepted with a warning:** things that will probably fail or underperform,
  like single-mode fibre on a multimode optic, SR facing LR, Cat5e at 10G,
  copper over 100 m, or fibre longer than the optic reaches.

## Tracing

Open a port and choose **Trace** to follow the connection through every
patch panel and outlet to the far end. The trace shows each port and cable
in order, the total length, and any warnings at the link's real speed. A
chain is:

- **complete** when both ends are active ports (e.g. switch port → panel →
  wall outlet → a PC's network card);
- **incomplete** when it stops at a passive port;
- **unconnected** with no cables.

You can give a whole chain one **colour** to match the cables in the rack.

## End devices on switch ports

Most things on a switch port aren't worth a cable record: a PC, a phone, a
printer, an access point. Click the port on the rack's drawing and choose
the device under **Plug in a device**; the list shows the devices at the
rack's site. The port shows as in use, and the device's page and the site's
device list show **Switch port**: which switch and port it's on.

If an [SNMP source](discovery.md) reads the switch's MAC table, the port's
panel lists the devices **seen on this port**; click **Connect** to record
one. Click **Disconnect** when it's unplugged. Each change is in the
**Activity** log.

An end device can be plugged into one switch port at a time. Cabled ports
(through a patch panel) still work as before.

## Seeing cables in the rack

A rack's page draws its devices with their ports, front and back.

- **Point at a port** to see its cable and, above the drawing, where it
  leads: `Core switch port 1 → Patch panel port 1 → Room 101 outlet port A`.
  On a phone, tap the port.
- **Click a port** for every step to the far end. **Connect a cable** and
  **Unplug** are there too; unplugging asks first.
- **Cables: All** draws every cable at once.
- A cable that runs to the other side of the rack ends in a **front** or
  **back** tag. One that leaves the rack is tagged with the device it goes to.
  Permanent cables in the walls aren't drawn, but they're in the list of steps.

## The patching view

Each rack has a **patching** tab listing every port in the rack with the
cables on both sides, its VLANs and where the chain ends. It's the page to
print before rearranging a rack.

## When devices move

- Within the same floor, cables stay.
- Moving to another floor removes cables to things that don't move with it.
- Devices that aren't in a building (just at a site) can't be cabled, but
  they can be plugged into a switch port as an end device.
- Moving a device to another project unplugs it from switch ports.

Every removed cable is listed in the change history (**Activity**).
