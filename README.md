<p><img src="web/public/favicon.svg" alt="Rackpath logo" width="96" height="96"></p>

# Rackpath

**Network documentation for IT teams and homelabs, written in Rust.** Keep your sites,
racks, ports, cables, IP addresses and VLANs in one place, and see what's plugged in
where on drawings that look like your real equipment.

[![Rust API](https://github.com/Stevy2191/Rackpath/actions/workflows/rust.yml/badge.svg?branch=main)](https://github.com/Stevy2191/Rackpath/actions/workflows/rust.yml)
[![Web app](https://github.com/Stevy2191/Rackpath/actions/workflows/web.yml/badge.svg?branch=main)](https://github.com/Stevy2191/Rackpath/actions/workflows/web.yml)
[![Release](https://img.shields.io/github/v/release/Stevy2191/Rackpath)](https://github.com/Stevy2191/Rackpath/releases/latest)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

![A rack in Rackpath, with one port selected and its cable traced to the PC at the other end](docs/screenshots/main.png)

Free and open source, and you host it yourself: one small Docker container with its data
in one SQLite file. Rackpath documents your network; it isn't a monitoring system.
Nothing on your network is scanned unless you turn that on.

## Install

On a Linux server with Docker and Docker Compose v2:

```bash
curl -fsSL https://raw.githubusercontent.com/Stevy2191/Rackpath/main/deploy.sh | bash
```

The script asks how people will reach Rackpath (its own HTTPS, your reverse proxy, or
plain HTTP for testing), starts it, and prints the first password for `admin`. Back up the
`.env` file it makes: it holds the key to your stored credentials.

**[The install guide](docs/guide/installation.md)** has the other ways to install, HTTPS
and every setting. **[Backups and updates](docs/guide/backups-and-updates.md)** covers
the rest.

## Your first site in five steps

1. **Sign in** as `admin`, choose your own password, and name your first project.
2. **Add a site**: **Sites** > **Add site**. Give it the block of IP addresses it uses, if
   you know it.
3. **Bring your devices in**: under **Integrations**, connect UniFi or Zabbix, or import a
   CSV file. Or click **Add device** and find the model by name.
4. **Add a rack** if you want one, and click a free space to put a device in it. Racks are
   optional.
5. **Connect the ports**: click a port on the drawing and choose what's plugged into it.
   From then on, pointing at the port shows where its cable goes.

## Highlights

**Racks and devices**
- Racks drawn to scale, front and back, with ports and power sockets where they are on the
  real device. Click a port to see its details; drag a device to move it.
- Ready-made layouts for common UniFi, Cisco Catalyst, FortiGate and FortiSwitch models.
  Devices that an import brings in get theirs by themselves.
- A port layout editor for everything else.
- Sites, buildings, floors and rooms, with floor plans you can draw rooms on.

**Ports and cabling**
- Patch cords and permanent cabling through patch panels and wall outlets, traced from end
  to end.
- Warnings about connectors, optics and cable types that don't go together.
- Power: outlets and cords, load on each feed and when one fails, and UPS runtime.

**IP addresses, VLANs and Wi-Fi**
- Prefixes that nest by themselves, DHCP pools and reserved ranges, a map of every address,
  and the next free one.
- VLANs and Wi-Fi networks, and which VLANs each port carries.

**Keeping it up to date**
- Integrations with UniFi Network, Protect and Access, Zabbix, and Windows DHCP and DNS,
  plus CSV import. An import that would change too much at once stops and asks.
- Network discovery, off by default: ping sweeps and read-only SNMP find what nobody wrote
  down and list it for you to review.

**Sharing**
- PDF reports with QR codes, bills of materials, CSV exports and network diagrams.
- Readers, editors and admins, for every project, one project or part of one.

**Security**
- Two-factor sign-in, which you can require for everyone, and a full change history.
- Stored keys and passwords are encrypted and never sent back to the browser.
- Discovery only looks at private addresses, and the container needs no extra privileges.

The **[guide](docs/guide/README.md)** explains each of these, also as a
[searchable website](https://stevy2191.github.io/Rackpath/).

<details>
<summary>More screenshots</summary>

<table>
  <tr>
    <td colspan="2"><a href="docs/screenshots/dark.png"><img src="docs/screenshots/dark.png" alt="The same rack in the dark theme, with all cables shown"></a><br><sub>Dark theme, with every cable shown</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshots/rack-back.png"><img src="docs/screenshots/rack-back.png" alt="The back of a rack, with power sockets and stacking connectors"></a><br><sub>The back of a rack</sub></td>
    <td width="50%"><a href="docs/screenshots/floor-plan.png"><img src="docs/screenshots/floor-plan.png" alt="A floor plan with three rooms and two racks"></a><br><sub>Floor plan</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshots/port-trace.png"><img src="docs/screenshots/port-trace.png" alt="A port's cable traced through a patch panel and a wall outlet to a PC"></a><br><sub>A cable traced from end to end</sub></td>
    <td width="50%"><a href="docs/screenshots/layout-editor.png"><img src="docs/screenshots/layout-editor.png" alt="The port layout editor, with the front and back of a switch"></a><br><sub>Port layout editor</sub></td>
  </tr>
  <tr>
    <td colspan="2"><a href="docs/screenshots/prefix.png"><img src="docs/screenshots/prefix.png" alt="A subnet's address map, with used addresses and a DHCP pool"></a><br><sub>Address map of a subnet</sub></td>
  </tr>
</table>

<sub>Screenshots show a made-up network.</sub>

</details>

## Building from source

```bash
git clone https://github.com/Stevy2191/Rackpath.git
cd Rackpath
sudo ./update.sh
```

This builds the Docker image from the newest code and starts it; run it again to update. To work
on the code, see **[api-rs/README.md](api-rs/README.md)** (the server, in Rust) and
**[web/README.md](web/README.md)** (the web app, in React and TypeScript).

## Documentation

| Read this | For |
|---|---|
| [Install](docs/guide/installation.md) | Ways to install, HTTPS, settings, moving from v1 |
| [First steps](docs/guide/first-steps.md) | Your account, projects, and how codes work |
| [Sites, racks and devices](docs/guide/places-and-devices.md) | Sites, buildings, floor plans, racks |
| [Ports and cabling](docs/guide/cabling.md) | Connecting ports and tracing cables |
| [IP addresses](docs/guide/ip-addresses.md) | Prefixes, DHCP pools, the address map |
| [VLANs and Wi-Fi](docs/guide/vlans-and-wifi.md) | VLANs, Wi-Fi networks and a port's VLANs |
| [Templates and power](docs/guide/templates-and-power.md) | Ready-made models, port layouts, power and UPS runtime |
| [Integrations](docs/guide/integrations.md) | UniFi, Zabbix, Windows DHCP/DNS and CSV files |
| [Network discovery](docs/guide/discovery.md) | Finding devices nobody documented |
| [Users and permissions](docs/guide/users-and-permissions.md) | Roles, invitations and limited access |
| [Reports, exports and moves](docs/guide/reports-and-moves.md) | PDF, CSV, diagrams, moving things |
| [Backups and updates](docs/guide/backups-and-updates.md) | What to back up, restoring, updating |
| [Changelog](CHANGELOG.md) | What's new in each version |
| [Troubleshooting](docs/guide/troubleshooting.md) | Common problems and what to check |
| [api-rs/README.md](api-rs/README.md) | The server, its API and the security model |

## License

Rackpath is licensed under the [MIT License](LICENSE).
