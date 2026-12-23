# Templates and power

## Device templates

A **template** describes a model once: its type, height, manufacturer,
model, power figures and **port layout**. Devices made from it get all of
that, and stay linked to it.

Open **Templates** in the sidebar.

### Built-in templates

Rackpath knows the ports of these models: where they are on the device, front
and back, and numbered as printed on it. Under **Find a model** when you add a
device, type part of the name, like "Pro Max 24" or "C9300-48P".

- **UniFi**: nearly 50 rack models (switches, Dream Machines, gateways,
  recorders and power gear).
- **Cisco**: Catalyst 9200, 9200L and 9300 with PoE+, 3850-12S, 4500X-16 and
  three of the 2960X.
- **Fortinet**: FortiGate 40F, 60F, 100F and 200F; FortiSwitch 148F, 648F and
  2048F.

A Cisco switch with a slot for an uplink module is listed without a module and
with common ones. If yours has another module, pick the one without and add its
ports in the layout editor.

A few things to know:

- The FortiGate 100F has ports 17 to 20 twice, as SFP and as RJ45. The RJ45
  ones are called T17 to T20.
- The FortiSwitch 2048F has ports 1 to 48 in three rows. Rackpath shows two,
  with every six ports in their own place.

Devices imported from UniFi or Zabbix get the layout of their model by
themselves. A device you already had is never changed: its page offers the
layout, and you see it in the editor before you save.

There are also general ones: 24/48-port switches, 24/48-port patch
panels, a 24-port fibre panel, 1U/2U servers, a firewall, 1500 VA and
3000 VA UPSes, a battery module, horizontal and vertical PDUs, a wall outlet
and an access point. Built-ins can't be edited: **Make a copy** in your
project and change the copy.

### Designing a template

The designer shows the device's front and rear faces as a grid (two port
rows per U, 48 columns). Draw **port groups** as rectangles:

1. Drag a rectangle on the face.
2. Set the group's **prefix** (up to 4 characters, e.g. `G` for `G1`…), the
   numbering order (*column major*: 1 above 2, the usual switch layout; or
   *row major*) and the port settings: connector, speed, PoE, outlet bank…
3. The preview names every port as you go. Groups with the same prefix share
   one sequence, left to right, front before rear.
4. Rename single ports if the model has odd names.

Overlapping groups, groups off the face, more than 99 ports in a group and
duplicate names are refused, and shown in red before you save.

### Editing a template that's in use

Saving a template updates **every device made from it**. Before it saves,
Rackpath shows exactly what will happen to each device:

- ports that stay keep their cables, VLANs and addresses, and any settings
  you changed on the port itself;
- ports that disappear are deleted, with their cables;
- a device that no longer fits its rack leaves it (it stays at its site).

If anything would be removed, you type the template's name to confirm. Ports
added to a device by hand are never touched.

## Port layout of a device

You don't need templates to say where a device's ports are. Select the device
in its rack (or open its **Ports** tab) and choose **Edit port layout**. It
shows the front and back together. It only changes the picture and the port
list, never the device itself.

- **Add** a block of network, fibre or power ports, or **start from a common
  layout**.
- **Move** a block by dragging it, also to the other side. The arrow keys and
  the buttons do the same. Ports keep their names, so their cables stay right.
- **Click a block** to choose how many ports it has, one row or two, and front
  or back. **More options** has the first number, letters before the number,
  numbering, connector and speed.
- **Undo** takes back one change at a time.

If several devices share the layout, choose **All devices like this** or
**Just this one**. If saving would remove ports or cables, you see the list
first and have to confirm it.

Settings you changed on a single port (its connector, side or role, for
example) stay as they are when you change its block. A port you added by hand
stays too; if a block gives it a place, it joins the layout as it is.

Built-in templates never change: saving makes your project its own copy, which
you'll find under Templates. A device without a template gets one from the
ports it has.

## Power

### Power ports and cords

Power outlets and inlets are ports with a power connector (C13/C14,
C19/C20, NEMA, Schuko, BS 1363, battery, DC). Templates for PDUs and UPSes
already have them.

A **power cord** is a cable from an outlet to an inlet. Mismatched families
(a C19 outlet to a C14 inlet) are allowed with a warning to check the cord.

### Power figures

On a device's **Power** tab: typical and maximum draw (W), and for UPSes and
PDUs their capacity (VA, W) and input voltage. For UPSes, add the runtime
curve from the datasheet (load in W → minutes); battery modules add their own
curve.

### The rack power summary

A rack's **Power** tab adds it all up per feed:

- each device's draw and what each UPS or PDU delivers;
- the **failover load**: what a feed carries if its partner fails;
- **UPS runtime** at the current and the failover load;
- outlets used per bank;
- warnings: overloaded, above 80%, a redundant pair that can't carry the
  load alone, devices with no cord, or no draw recorded.

## Sources

The models were drawn by hand from the makers' published product pictures,
guides and specifications, and checked against the public-domain (CC0)
[NetBox device type library](https://github.com/netbox-community/devicetype-library).
Rackpath contains none of their pictures, and isn't connected to Ubiquiti,
Cisco or Fortinet.
