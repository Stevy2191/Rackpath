// Takes the README's screenshots from a made-up network, using the release
// server and the built app:
//   node docs/screenshots/take.mjs [output folder]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const out = process.argv[2] || here;
const require = createRequire(join(root, 'web/package.json'));
let chromium;
for (const p of ['playwright', '/opt/node-tools/node_modules/playwright']) {
  try {
    ({ chromium } = require(p));
    break;
  } catch {
    /* next */
  }
}
if (!chromium) throw new Error('Playwright not found: npm i -D playwright');

const port = 20000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
const data = mkdtempSync(join(tmpdir(), 'rackpath-shots-'));
const server = spawn(join(root, 'api-rs/target/release/rackpath'), ['serve'], {
  env: { ...process.env, RACKPATH_ENCRYPTION_KEY: '07'.repeat(32), RACKPATH_DATA_DIR: data, RACKPATH_BIND: `127.0.0.1:${port}`, RACKPATH_WEB_DIR: join(root, 'web/dist'), RACKPATH_LOG: 'warn', RACKPATH_UPDATE_CHECK: 'false' },
});
const first = await new Promise((resolve, reject) => {
  let log = '';
  const read = (d) => {
    log += d;
    const m = log.match(/password: (\S+)/);
    if (m) resolve(m[1]);
  };
  server.stdout.on('data', read);
  server.stderr.on('data', read);
  setTimeout(() => reject(new Error(`no password in output:\n${log}`)), 15000).unref();
});

const PLAN = `<body style="margin:0"><svg width="1200" height="700" style="background:#fff" fill="none" stroke="#334" stroke-width="8">
  <rect x="40" y="40" width="1120" height="620"/><path d="M400 40V250M400 330V660M400 390H760M840 390H1160M800 40V390"/>
  <g stroke-width="3" stroke="#aab"><path d="M400 250A80 80 0 0 1 480 330M760 390A80 80 0 0 0 840 470"/>
  <rect x="480" y="470" width="120" height="60"/><rect x="480" y="560" width="120" height="60"/><rect x="680" y="470" width="120" height="60"/><rect x="680" y="560" width="120" height="60"/>
  <rect x="900" y="150" width="180" height="110" rx="50"/><rect x="940" y="500" width="120" height="80"/></g></svg>`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, baseURL: base });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password').fill(first);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Current password').fill(first);
  await page.getByLabel('New password', { exact: true }).fill('screenshot-password');
  await page.getByLabel('New password again').fill('screenshot-password');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('heading', { name: 'Projects' }).waitFor();

  const call = async (method, path, body) => {
    const r = await page.request[method](`/api${path}`, { data: body, headers: { origin: base } });
    if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  };
  const poly = (x, y, x2, y2) => ({ type: 'polygon', points: [[x, y], [x2, y], [x2, y2], [x, y2]] });

  const pid = (await call('post', '/projects', { code: 'EXAMPLE', name: 'Example Ltd' })).id;
  const p = `/projects/${pid}`;
  const building = await call('post', `${p}/locations`, { code: 'HQ', name: 'Head office' });
  const floor = (await call('get', `/locations/${building.id}`)).floors[0].id;
  const drawing = await context.newPage();
  await drawing.setViewportSize({ width: 1200, height: 700 });
  await drawing.setContent(PLAN);
  const image = await drawing.screenshot({ scale: 'css' });
  await drawing.close();
  const sent = await page.request.put(`/api/floors/${floor}/plan-image`, { data: image, headers: { origin: base, 'content-type': 'image/png' } });
  if (!sent.ok()) throw new Error(await sent.text());
  const room = (code, name, shape) => call('post', `/floors/${floor}/rooms`, { code, name, shape });
  const comms = await room('COMMS', 'Comms room', poly(44, 44, 396, 656));
  const meeting = await room('MEET', 'Meeting room', poly(804, 44, 1156, 386));
  const office = await room('OFFICE', 'Office', poly(404, 394, 1156, 656));
  const rack = (await call('post', `/rooms/${comms.id}/racks`, { code: 'RK01', name: 'Main rack', u_height: 12 })).id;
  await call('patch', `/racks/${rack}`, { plan_x: 160, plan_y: 160, plan_rotation: 0 });
  const rack2 = (await call('post', `/rooms/${comms.id}/racks`, { code: 'RK02', name: 'Servers', u_height: 18 })).id;
  await call('patch', `/racks/${rack2}`, { plan_x: 290, plan_y: 160, plan_rotation: 0 });

  const { templates } = await call('get', `${p}/templates`);
  const template = (key) => {
    const t = templates.find((x) => x.builtin_key === key || x.model === key);
    if (!t) throw new Error(`no template ${key}: ${templates.map((x) => x.builtin_key).join(' ')}`);
    return t.id;
  };
  const made = {};
  const device = async (key, u, code, name, more = {}) => {
    const d = await call('post', `${p}/devices`, { template_id: key ? template(key) : undefined, code, name, placement: { type: 'rack', rack_id: rack, u }, ...more });
    made[code] = d.id;
    return d.id;
  };
  await device('patch-panel-24', 12, 'PP01', 'Office panel');
  await device('C9300-48P + C9300-NM-8X', 11, 'SW01', 'Core switch');
  await device('patch-panel-24', 10, 'PP02', 'Wi-Fi panel');
  await device('USW-Pro-24-PoE', 9, 'SW02', 'Access switch');
  await device('FG-100F', 7, 'FW01', 'Firewall');
  await device('UNVR', 6, 'NVR01', 'Camera recorder');
  await device('server-2u', 4, 'SRV01', 'Virtual machines');
  await device('ups-3000', 1, 'UPS01', 'UPS');
  const inRoom = (r, device_type, code, name) => device(null, 0, code, name, { device_type, placement: { type: 'room', room_id: r.id } });
  await inRoom(office, 'wall_outlet', 'WO01', 'Office outlets');
  await inRoom(meeting, 'wall_outlet', 'WO02', 'Ceiling outlets');
  await inRoom(office, 'desktop', 'PC01', 'Reception PC');
  await call('post', `/devices/${made.WO01}/ports/bulk`, { count: 24 });
  await call('post', `/devices/${made.WO02}/ports/bulk`, { count: 24 });
  await call('post', `/devices/${made.PC01}/ports`, { code: 'NIC1' });

  const ports = {};
  for (const code in made) ports[code] = (await call('get', `/devices/${made[code]}/ports`)).ports.filter((x) => x.medium !== 'power').sort((x, y) => (Number(x.code) || 999) - (Number(y.code) || 999));
  const at = (code, i) => ports[code][i].id;
  const cable = (kind, a, b, more = {}) => call('post', '/connections', { kind, a, b, ...more });
  for (const [panel, outlet, sw] of [['PP01', 'WO01', 'SW01'], ['PP02', 'WO02', 'SW02']])
    for (let i = 0; i < (panel === 'PP01' ? 20 : 12); i++) {
      await cable('permanent', { port_id: at(panel, i), side: 'rear' }, { port_id: at(outlet, i), side: 'rear' }, { cable_type: 'Cat6A', length_m: 20 + i });
      if (i % 7 !== 5) await cable('patch', { port_id: at(sw, i) }, { port_id: at(panel, i), side: 'front' }, { cable_type: 'Cat6A', length_m: 0.5 });
    }
  await cable('patch', { port_id: at('WO01', 0), side: 'front' }, { port_id: at('PC01', 0) }, { cable_type: 'Cat6A', length_m: 2 });
  const named = (code, name) => ports[code].find((x) => x.code === name).id;
  await cable('patch', { port_id: at('SW01', 40) }, { port_id: named('FW01', '1') }, { cable_type: 'Cat6A', length_m: 1 });
  await cable('patch', { port_id: at('SW01', 41) }, { port_id: at('SRV01', 0) }, { cable_type: 'Cat6A', length_m: 2 });
  await cable('patch', { port_id: at('SW01', 42) }, { port_id: at('SW02', 20) }, { cable_type: 'Cat6A', length_m: 0.5 });

  const vlan = {};
  for (const [vid, name, color] of [[10, 'Management', '#4f7cff'], [20, 'Office', '#2fa36b'], [30, 'Wi-Fi', '#b061d6'], [40, 'Cameras', '#d99a2b']]) vlan[vid] = (await call('post', `${p}/vlans`, { vid, name, color })).id;
  for (let i = 0; i < 20; i++) await call('put', `/ports/${at('SW01', i)}/vlans`, { untagged: vlan[20], tagged: [] });
  const net = async (vid, role) => call('post', `${p}/prefixes`, { cidr: `10.20.${vid}.0/24`, role, vlan_id: vlan[vid], gateway: `10.20.${vid}.1`, description: `Head office` });
  await call('post', `${p}/prefixes`, { cidr: '10.20.0.0/16', role: 'users', description: 'Example Ltd' });
  const office24 = await net(20, 'users');
  for (const v of [10, 30, 40]) await net(v, 'users');
  await call('post', `/prefixes/${office24.id}/ranges`, { start: '10.20.20.100', end: '10.20.20.199', kind: 'dhcp_pool', description: 'Office PCs' });
  const ip = (address, code, dns) => call('post', `${p}/addresses`, { address, device_id: made[code], dns_name: dns && `${dns}.example.com` });
  await ip('10.20.10.2', 'SW01', 'sw01');
  await ip('10.20.10.3', 'SW02', 'sw02');
  await ip('10.20.20.1', 'FW01', 'fw01');
  await ip('10.20.20.10', 'SRV01', 'files');
  await ip('10.20.20.104', 'PC01', 'reception');
  for (const n of [11, 12, 15, 20, 21, 22, 30, 31, 50, 51, 52, 53]) await call('post', `${p}/addresses`, { address: `10.20.20.${n}`, dns_name: `printer-${n}.example.com` });

  const app = `/p/${pid}`;
  const shot = async (name, path, ready, before, height = 900) => {
    await page.setViewportSize({ width: 1440, height });
    await page.goto(app + path);
    await page.locator(ready).first().waitFor();
    await before?.();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(out, `${name}.png`) });
  };
  const click = (code, name) => async () => {
    await page.locator(`[data-device="${code}"] [data-port="${name}"]`).click();
    await page.locator('aside.rack-side.open').waitFor();
  };
  await shot('main', `/racks/${rack}`, '[data-port]', click('SW01', '1'));
  await shot('rack-back', `/racks/${rack}`, '[data-port]', () => page.getByRole('button', { name: 'Back', exact: true }).click());
  await shot('layout-editor', `/devices/${made.SW02}/layout`, '.layout-block', undefined, 640);
  await shot('floor-plan', `/floors/${floor}`, 'svg.plan image');
  await shot('port-trace', `/ports/${at('SW01', 0)}`, 'main h1', undefined, 640);
  await shot('prefix', `/ipam/prefixes/${office24.id}`, 'main h1', () => page.getByRole('tab', { name: 'Address map' }).click());
  await page.evaluate(() => localStorage.setItem('rackpath.theme', 'dark'));
  await shot('dark', `/racks/${rack}`, '[data-port]', async () => {
    await page.getByRole('button', { name: 'All', exact: true }).click();
  });
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true, force: true });
}
