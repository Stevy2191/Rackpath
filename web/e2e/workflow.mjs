// Set-up shortcuts: the overview's Get started steps, a one-floor location
// showing its racks directly, Add rack with a "Where" picker, and placing a
// device that waits in Unplaced. Uses its own project.
import { strict as assert } from 'node:assert';

import { join } from 'node:path';

export default function (test, { base, shots }) {
  const snap = async (page, name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }));
  const s = {};
  const call = async (page, method, path, data) => {
    const r = await page.request[method](base + path, data ? { data } : undefined);
    assert.ok(r.ok(), `${method} ${path}: ${r.status()} ${await r.text()}`);
    return r.status() === 204 ? null : r.json();
  };

  test('a new project walks from Get started to a site, a building and a rack', async (page) => {
    s.pid = (await call(page, 'post', '/api/projects', { code: 'HOMELAB', name: 'Home lab' })).id;
    await page.goto(`${base}/p/${s.pid}`);
    const steps = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Get started' }) });
    await steps.getByRole('button', { name: 'Add site' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill('Home');
    await page.getByRole('dialog').getByLabel('IP block (optional)').fill('10.1.0.0/16');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor();
    await page.getByText('10.1.0.0/16').first().waitFor();
    // A building for the racks.
    await page.getByRole('button', { name: 'Add building' }).click();
    await page.getByRole('dialog').getByLabel('Name').first().fill('House');
    await page.getByRole('button', { name: 'Save' }).click();
    // One floor, no rooms drawn: the building opens on its racks.
    await page.getByRole('heading', { name: 'Racks side by side' }).waitFor();
    assert.match((await page.locator('.crumbs').innerText()).replace(/\s+/g, ' '), /Sites \/ Home \/ House/);
    await page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Racks side by side' }) }).getByRole('button', { name: 'Add rack' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByText('In HOUSE').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] input')].some((i) => i.value === 'RK01'));
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('heading', { level: 1, name: 'RK01' }).waitFor();
    s.rack = Number(page.url().split('/').pop());
  });

  test('a device at the site is brought into the rack by clicking a free U', async (page) => {
    // With one site, a new device belongs to it.
    const d = await call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'switch', name: 'Core switch' });
    assert.equal(d.site.name, 'Home');
    await page.goto(`${base}/p/${s.pid}`);
    await page.getByText('1 device(s)').first().waitFor();
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    await page.getByRole('button', { name: 'Bring in a device (1 not in a rack)' }).waitFor();
    await page.getByRole('button', { name: 'Add a device at U10' }).click();
    await page.getByRole('button', { name: "A device that isn't in a rack yet (1)" }).click();
    const dlg = page.getByRole('dialog');
    assert.equal(await dlg.getByLabel('Position (U)').inputValue(), '10');
    assert.match(await dlg.getByLabel('Device', { exact: true }).locator('option:checked').innerText(), /Core switch/);
    await page.getByRole('button', { name: 'Place it' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    // Names lead on the rack.
    await page.locator('.rack-device', { hasText: 'Core switch' }).first().waitFor();
    assert.equal(await page.getByRole('button', { name: /Bring in a device/ }).count(), 0, 'nothing left to bring in');
    // Both steps done: Get started is gone.
    await page.goto(`${base}/p/${s.pid}`);
    await page.locator('h2', { hasText: 'Sites' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Get started' }).count(), 0);
  });

  test('deleting a device from its page goes back to the rack', async (page) => {
    const d = await call(page, 'post', `/api/projects/${s.pid}/devices`, {
      device_type: 'patch_panel', name: 'Old panel', placement: { type: 'rack', rack_id: s.rack, u: 30, face: 'front', mount: 'full_width' },
    });
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    await page.locator(`.rack-device[data-device=${d.code}]`).click();
    await page.locator('aside').getByRole('link', { name: 'Open device' }).click();
    await page.getByRole('heading', { level: 1, name: /Old panel/ }).waitFor();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByLabel(`Type ${d.code} to confirm`).fill(d.code);
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await page.waitForURL(new RegExp(`/racks/${s.rack}$`));
  });

  test('racks stand side by side in rows, front and rear', async (page) => {
    const loc = (await call(page, 'get', `/api/projects/${s.pid}/locations`))[0];
    const l = await call(page, 'get', `/api/locations/${loc.id}`);
    const floor = await call(page, 'get', `/api/floors/${l.floors[0].id}`);
    const room = floor.rooms[0].id;
    await call(page, 'patch', `/api/racks/${s.rack}`, { row_label: 'A', row_position: 1 });
    const rk2 = await call(page, 'post', `/api/rooms/${room}/racks`, { code: 'RK02', u_height: 24, row_label: 'A', row_position: 2 });
    await call(page, 'post', `/api/rooms/${room}/racks`, { code: 'RK03', u_height: 12 });
    await call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'patch_panel', placement: { type: 'rack', rack_id: rk2.id, u: 20, face: 'front', mount: 'full_width' } });

    await page.goto(`${base}/p/${s.pid}/locations/${loc.id}`);
    const rowA = page.getByRole('region', { name: 'Row A' });
    await rowA.waitFor();
    const order = async (region) => (await region.locator('.rack-row-head a').allInnerTexts()).join(' ');
    assert.equal(await order(rowA), 'RK01 RK02');
    await page.getByRole('region', { name: 'Racks not in a row' }).getByText('RK03').waitFor();
    await snap(page, 'rack-row');
    // From the rear the row is mirrored.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    assert.equal(await order(rowA), 'RK02 RK01');
    await page.getByRole('button', { name: 'Front', exact: true }).click();

    // Drag a device from one rack into another.
    await rowA.locator('.rack-device[data-device=PP01]').dragTo(rowA.locator('.rack-row-item').first().getByRole('button', { name: 'Add a device at U30' }));
    await page.waitForFunction(() => document.querySelectorAll('.rack-row-item')[0]?.querySelector('[data-device=PP01]'));
    // Drag a rack's heading onto another to reorder the row (both in view,
    // so the page doesn't scroll mid-drag).
    const size = page.viewportSize();
    await page.setViewportSize({ width: size.width, height: 1500 });
    await rowA.locator('.rack-row-head').nth(1).dragTo(rowA.locator('.rack-row-head').nth(0));
    await page.setViewportSize(size);
    await page.getByText('Row A reordered').waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="Row A"] .rack-row-head a')?.textContent === 'RK02');
    const racks = (await call(page, 'get', `/api/rooms/${room}`)).racks.map((r) => `${r.code}:${r.row_label}${r.row_position}`);
    assert.deepEqual(racks.slice(0, 2), ['RK02:A1', 'RK01:A2']);
  });

  test('a rack records its kind and make', async (page) => {
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    await page.getByRole('button', { name: 'Edit' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Type').selectOption({ label: 'Two-post open frame' });
    await dlg.getByLabel('Manufacturer').fill('StarTech');
    await dlg.getByLabel('Model', { exact: true }).fill('2POSTRACK25');
    await snap(page, 'rack-form');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByText('Two-post open frame · StarTech 2POSTRACK25').waitFor();
  });

  test('a device is created from an IP address and linked to it', async (page) => {
    const a = await call(page, 'post', `/api/projects/${s.pid}/addresses`, { address: '10.77.0.5', description: 'Office printer', mac: '00:11:22:33:44:99', dns_name: 'printer.home.lan' });
    await page.goto(`${base}/p/${s.pid}/ipam/addresses/${a.id}`);
    await page.getByRole('button', { name: 'Create device' }).click();
    const dlg = page.getByRole('dialog');
    assert.equal(await dlg.getByLabel('Name', { exact: true }).inputValue(), 'Office printer');
    assert.equal(await dlg.getByLabel('Hostname').inputValue(), 'printer.home.lan');
    assert.equal(await dlg.getByLabel('MAC address').inputValue(), '00:11:22:33:44:99');
    await dlg.getByLabel('Type').selectOption({ label: 'Printer' });
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText(/and linked 10\.77\.0\.5 to it/).waitFor();
    await page.locator('.kv').getByRole('link', { name: 'Office printer' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Create device' }).count(), 0);
  });

  test('mini PCs sit side by side on a shelf, in the order they stand', async (page) => {
    const shelf = await call(page, 'post', `/api/projects/${s.pid}/devices`, {
      device_type: 'tray', name: 'Mini PC shelf', placement: { type: 'rack', rack_id: s.rack, u: 5, face: 'front', mount: 'full_width' },
    });
    for (const name of ['pve1', 'pve2', 'pve3']) {
      await call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'server', name, placement: { type: 'tray', tray_id: shelf.id } });
    }
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    const items = page.getByLabel(`On shelf ${shelf.code}`).locator('.shelf-item');
    await items.nth(2).waitFor();
    const names = async () => (await items.locator('.rack-device-title').allTextContents()).join(' ');
    assert.equal(await names(), 'pve1 pve2 pve3');
    await items.nth(0).scrollIntoViewIfNeeded();
    await snap(page, 'shelf');
    // Drag pve3 onto pve1: it goes first.
    await items.nth(2).dragTo(items.nth(0));
    await page.waitForFunction((code) => [...document.querySelectorAll(`[aria-label="On shelf ${code}"] .rack-device-title`)].map((e) => e.textContent).join(' ') === 'pve3 pve1 pve2', shelf.code);
    // The shelf's panel adds a fourth.
    await page.locator('.rack-device', { has: page.getByLabel(`On shelf ${shelf.code}`) }).click({ position: { x: 3, y: 3 } });
    await page.getByText(`On ${shelf.code} (3)`).waitFor();
    await page.getByRole('button', { name: 'Add on shelf' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Type').selectOption({ label: 'Server' });
    await dlg.getByLabel('Name', { exact: true }).fill('pve4');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.waitForFunction((code) => document.querySelectorAll(`[aria-label="On shelf ${code}"] .shelf-item`).length === 4, shelf.code);
  });

  test('a device just at the site is put in a rack from its page or the device list', async (page) => {
    // Adding a device: the most common type first, name first.
    await page.goto(`${base}/p/${s.pid}/devices`);
    await page.getByRole('button', { name: 'Add device' }).click();
    const dlg = page.getByRole('dialog');
    assert.match(await dlg.getByLabel('Type').locator('option:checked').innerText(), /Server/);
    await dlg.getByLabel('Name', { exact: true }).fill('pve9');
    await page.getByRole('button', { name: 'Save' }).click();
    // It belongs to the site; a rack is optional.
    await page.getByRole('heading', { level: 1, name: /pve9/ }).waitFor();
    await page.locator('.kv').getByRole('link', { name: 'Home' }).waitFor();
    await page.locator('.kv').getByRole('button', { name: 'Put it in a rack' }).click();
    await dlg.getByLabel('Rack').selectOption({ label: 'HOUSE / RK01' });
    await dlg.getByLabel('Position (U)').fill('38');
    await page.getByRole('button', { name: 'Place it' }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.locator('.crumbs').getByText('RK01').waitFor();
    assert.equal(await page.locator('.crumbs').getByText('DEFAULT').count(), 0, 'no floor 0 / DEFAULT room in the breadcrumbs');
    // From the list.
    const ap = await call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'access_point', name: 'Hall AP' });
    await page.goto(`${base}/p/${s.pid}/devices`);
    await page.getByRole('button', { name: 'Put Hall AP in a rack' }).click();
    await dlg.getByLabel('Where').selectOption({ label: 'HOUSE' });
    await page.getByRole('button', { name: 'Place it' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    const placed = await call(page, 'get', `/api/devices/${ap.id}`);
    assert.equal(placed.placement.type, 'room');
    // The site's page lists every device there.
    const site = (await call(page, 'get', `/api/projects/${s.pid}/sites`))[0];
    await page.goto(`${base}/p/${s.pid}/sites/${site.id}`);
    for (const name of ['Core switch', 'pve9', 'Hall AP']) await page.getByRole('table').getByText(name, { exact: true }).waitFor();
  });

  test('a VLAN added to a site gets its subnet from the site block, and lists its devices', async (page) => {
    const site = (await call(page, 'get', `/api/projects/${s.pid}/sites`))[0];
    await page.goto(`${base}/p/${s.pid}/sites/${site.id}?tab=network`);
    await page.getByText('Each VLAN gets a /24 numbered by the VLAN').waitFor();
    await page.getByRole('button', { name: 'Add a VLAN' }).first().click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('VLAN number').fill('20');
    await dlg.getByLabel('Name', { exact: true }).fill('Users');
    assert.equal(await dlg.getByLabel('Subnet').inputValue(), '10.1.20.0/24', 'filled in from 10.1.0.0/16');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    // A device with an address in it.
    const pc = await call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'desktop', name: 'Office desktop' });
    await call(page, 'post', `/api/projects/${s.pid}/addresses`, { address: '10.1.20.105', device_id: pc.id });
    await page.reload();
    const card = page.locator('a.card', { hasText: '10.1.20.0/24' });
    await card.getByText('1 device(s)').waitFor();
    await snap(page, 'site-network');
    await card.click();
    await page.getByRole('heading', { level: 1, name: /Users/ }).waitFor();
    assert.match((await page.locator('.crumbs').innerText()).replace(/\s+/g, ' '), /Sites \/ Home/);
    await page.getByRole('table').getByText('Office desktop').waitFor();
    await page.getByRole('table').getByText('10.1.20.105').waitFor();

    // The device's Edit dialog leads with name, type, IP address and status; its IP can change there.
    await page.getByRole('table').getByText('Office desktop').click();
    await page.getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog');
    assert.equal(await edit.getByLabel('IP address').inputValue(), '10.1.20.105');
    assert.equal(await edit.getByLabel('Serial number').isVisible(), false, 'the rest is under More details');
    await edit.getByLabel('IP address').fill('10.1.20.106');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.locator('.kv').getByText('10.1.20.106').waitFor();
  });
}
