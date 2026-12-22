// Ports, cables, the rack patching view, tracing and IP addresses on a
// device. Runs after places.mjs: signed in, project ACME, room SR1.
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

  test('add numbered ports on a device page', async (page) => {
    s.pid = (await call(page, 'get', '/api/projects')).find((p) => p.code === 'ACME').id;
    const room = (await call(page, 'get', `/api/projects/${s.pid}/places`)).find((p) => p.kind === 'room' && p.path.endsWith('/SR1'));
    s.rack = (await call(page, 'post', `/api/rooms/${room.id}/racks`, { code: 'RK02', u_height: 42 })).id;
    const dev = (body) => call(page, 'post', `/api/projects/${s.pid}/devices`, body);
    s.sw = await dev({ device_type: 'switch', code: 'SW20', name: 'Access switch', placement: { type: 'rack', rack_id: s.rack, u: 30 } });
    s.pp = await dev({ device_type: 'patch_panel', code: 'PP01', placement: { type: 'rack', rack_id: s.rack, u: 32 } });
    s.pc = await dev({ device_type: 'desktop', code: 'DP01', name: 'Reception PC', placement: { type: 'room', room_id: room.id } });
    await call(page, 'post', `/api/devices/${s.pp.id}/ports/bulk`, { count: 24 });
    s.wo = await dev({ device_type: 'wall_outlet', code: 'WO01', placement: { type: 'room', room_id: room.id } });
    const nic = await call(page, 'post', `/api/devices/${s.pc.id}/ports`, { code: 'NIC1' });
    const outlet = await call(page, 'post', `/api/devices/${s.wo.id}/ports`, { code: 'A' });
    s.deskPatch = { kind: 'patch', a: { port_id: outlet.id }, b: { port_id: nic.id }, cable_type: 'Cat6', length_m: 2 };

    await page.goto(`${base}/p/${s.pid}/devices/${s.sw.id}?tab=ports`);
    await page.getByRole('button', { name: 'Add numbered ports' }).click();
    await page.getByLabel('How many').fill('8');
    await page.getByText('Creates 1 … 8.').waitFor();
    await page.getByRole('button', { name: 'Save' }).click();
    await page.locator('tr[data-port="8"]').waitFor();
    assert.equal(await page.locator('tbody tr[data-port]').count(), 8);
  });

  test('a permanent cable from a panel rear to a wall outlet', async (page) => {
    await page.goto(`${base}/p/${s.pid}/devices/${s.pp.id}?tab=ports`);
    await page.getByRole('button', { name: 'Connect 01 rear' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Find a device').fill('WO01');
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] select option')].some((o) => o.textContent.includes('WO01')));
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] select option')].some((o) => o.textContent.startsWith('A ')));
    assert.equal(await dlg.getByLabel('Cable', { exact: true }).inputValue(), 'permanent');
    await dlg.getByLabel('Cable type').selectOption('Cat6');
    await dlg.getByLabel('Length (m)').fill('30');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    const row = page.locator('tr[data-port="01"]');
    await row.getByText('WO01 A').waitFor();
    // Patching needs a permanent cable behind the panel port first.
    assert.equal(await row.getByRole('button', { name: 'Connect 01 front' }).count(), 1);
    assert.equal(await page.locator('tr[data-port="02"]').getByRole('button', { name: 'Connect 02 front' }).count(), 0);
    assert.match(await row.innerText(), /Cat6 · 30 m/);
  });

  test('patch a switch port to the panel in the rack patching view, and trace it', async (page) => {
    await call(page, 'post', '/api/connections', s.deskPatch);
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}?view=patching`);
    await page.locator('tr.group-row').filter({ hasText: 'SW20' }).waitFor();
    assert.equal(await page.locator('tr.group-row').count(), 2);
    await page.locator('tr.group-row').filter({ hasText: 'SW20' }).locator('xpath=following-sibling::tr[1]').getByRole('button', { name: 'Connect 1 front' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Find a device').fill('PP01');
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] select option')].some((o) => o.textContent.startsWith('01 ')));
    assert.equal(await dlg.getByLabel('Cable', { exact: true }).inputValue(), 'patch');
    await dlg.getByLabel('Length (m)').fill('1');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    const trace = page.locator('.trace');
    await trace.getByText('Complete').waitFor();
    assert.equal(await trace.locator('.trace-port').count(), 4);
    assert.match(await trace.innerText(), /33 m in total/);
    assert.match(await trace.innerText(), /DP01 NIC1/);
    await snap(page, 'rack-patching');
  });

  test('port page: chain colour, change and remove a cable', async (page) => {
    const ports = (await call(page, 'get', `/api/devices/${s.sw.id}/ports`)).ports;
    const p01 = ports.find((p) => p.code === '1');
    await page.goto(`${base}/p/${s.pid}/ports/${p01.id}`);
    await page.getByRole('heading', { level: 1, name: /Port 1/ }).waitFor();
    await page.locator('.trace').getByText('Complete').waitFor();
    await page.getByLabel('Chain colour').fill('#ff8800');
    await page.getByRole('button', { name: 'Colour the patch cords' }).click();
    await page.waitForResponse((r) => r.url().includes('/trace'));
    const conn = (await call(page, 'get', `/api/ports/${p01.id}`)).front;
    assert.equal(conn.color, '#ff8800');
    await snap(page, 'port');

    await page.getByRole('button', { name: 'Change' }).click();
    await page.getByRole('dialog').getByLabel('Label').fill('P-01');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByText('P-01').first().waitFor();
    await page.getByRole('button', { name: 'Change' }).click();
    await page.getByRole('button', { name: 'Remove cable' }).click();
    await page.getByRole('button', { name: 'Click again to remove the cable' }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByText('Nothing connected').waitFor();
    await page.locator('.trace').getByText('Not connected').waitFor();
  });

  test('IP addresses on the device page', async (page) => {
    await call(page, 'post', `/api/projects/${s.pid}/prefixes`, { cidr: '10.9.0.0/24' });
    await call(page, 'post', `/api/projects/${s.pid}/addresses`, { address: '10.9.0.20', device_id: s.sw.id, dns_name: 'sw20.acme.lan' });
    await page.goto(`${base}/p/${s.pid}/devices/${s.sw.id}`);
    await page.getByRole('tab', { name: 'IP addresses' }).click();
    await page.getByRole('link', { name: /10\.9\.0\.20/ }).waitFor();
    assert.match(await page.locator('tbody').innerText(), /sw20\.acme\.lan/);
    assert.match(page.url(), /tab=addresses/);
  });

  const portOn = (page, code, port) => page.locator(`[data-device="${code}"] [data-port="${port}"]`);
  const openRack = async (page) => {
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    await portOn(page, 'SW20', '1').waitFor();
  };
  const back = (page) => page.getByRole('button', { name: 'Back', exact: true }).click();

  test('rack page: click a switch port and plug in an end device', async (page) => {
    await openRack(page);
    assert.equal(await page.locator('[data-device="SW20"] [data-port]').count(), 8);
    assert.equal(await portOn(page, 'SW20', '3').getAttribute('data-use'), 'free');
    await portOn(page, 'SW20', '3').click();
    const panel = page.locator('aside');
    await panel.getByText('Port 3', { exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('aside select option')].some((o) => o.textContent.startsWith('Reception PC')));
    const pcOption = await panel.locator('select option', { hasText: 'Reception PC' }).getAttribute('value');
    await panel.getByLabel('Plug in a device').selectOption(pcOption);
    await panel.getByRole('button', { name: 'Connect', exact: true }).click();
    await panel.getByRole('link', { name: 'Reception PC' }).waitFor();
    await page.locator('[data-device="SW20"] [data-port="3"][data-use="used"]').waitFor();
    await snap(page, 'rack-port');

    // The PC shows which switch port it's on.
    await page.goto(`${base}/p/${s.pid}/devices/${s.pc.id}`);
    await page.getByRole('link', { name: 'port 3' }).waitFor();

    // Colour by VLAN, then unplug.
    await openRack(page);
    await page.getByRole('button', { name: 'VLAN', exact: true }).click();
    await portOn(page, 'SW20', '3').click();
    await page.getByRole('button', { name: 'Disconnect Reception PC' }).click();
    await page.locator('[data-device="SW20"] [data-port="3"][data-use="free"]').waitFor();
  });

  test('rack page: a cable shows when you point at its port, or all at once', async (page) => {
    const sw = (await call(page, 'get', `/api/devices/${s.sw.id}/ports`)).ports;
    const pp = (await call(page, 'get', `/api/devices/${s.pp.id}/ports`)).ports;
    const id = (list, code) => list.find((p) => p.code === code).id;
    await call(page, 'post', '/api/connections', { kind: 'patch', a: { port_id: id(sw, '1') }, b: { port_id: id(pp, '01'), side: 'front' } });
    await openRack(page);
    assert.equal(await page.locator('[data-cable]').count(), 0);
    await portOn(page, 'SW20', '1').hover();
    await page.locator('[data-cable]').waitFor();
    assert.equal(await page.locator('[data-cable]').count(), 1);
    assert.match(await page.locator('.rack-summary').innerText(), /Access switch port 1 → PP01 port 01 → WO01 port A/);
    await snap(page, 'rack-pointing');
    await page.getByRole('heading', { level: 1 }).hover();
    await page.locator('[data-cable]').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await page.locator('[data-cable]').waitFor();
    // A panel port with no cable behind it says so.
    assert.equal(await portOn(page, 'PP01', '02').getAttribute('data-use'), 'nowire');
    assert.match(await portOn(page, 'PP01', '02').getAttribute('aria-label'), /no wire behind it/);
  });

  test('rack page: unplugging asks first', async (page) => {
    await openRack(page);
    await portOn(page, 'SW20', '1').click();
    const panel = page.locator('aside');
    await panel.locator('.trace').getByText('PP01 01').waitFor();
    await panel.getByRole('button', { name: 'Unplug', exact: true }).click();
    await panel.getByRole('button', { name: 'Keep it' }).click();
    assert.equal(await portOn(page, 'SW20', '1').getAttribute('data-use'), 'used');
    await panel.getByRole('button', { name: 'Unplug', exact: true }).click();
    await panel.getByRole('button', { name: 'Yes, unplug it' }).click();
    await page.locator('[data-device="SW20"] [data-port="1"][data-use="free"]').waitFor();
    // And plug it back in from here.
    await panel.getByRole('button', { name: 'Connect a cable' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Find a device').fill('PP01');
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] select option')].some((o) => o.textContent.startsWith('01 ')));
    await dlg.getByRole('button', { name: 'Connect', exact: true }).click();
    await dlg.waitFor({ state: 'detached' });
    await page.locator('[data-device="SW20"] [data-port="1"][data-use="used"]').waitFor();
  });

  test('rack page: the back, and a device turned around', async (page) => {
    await openRack(page);
    await back(page);
    const sw = page.locator('.rack-device[data-device="SW20"]');
    await sw.getByText('ports on the front').waitFor();
    assert.equal(await sw.locator('[data-port]').count(), 0);
    await snap(page, 'rack-back');
    await sw.click();
    await page.getByRole('button', { name: 'Turn around' }).click();
    await portOn(page, 'SW20', '1').waitFor();
    // Moving it keeps it turned around.
    await sw.locator('.rack-device-title').dragTo(page.getByRole('button', { name: 'Add a device at U28' }));
    await page.waitForFunction(() => /U28/.test(document.querySelector('aside .kv')?.textContent ?? ''));
    await page.reload();
    await page.locator('.rack-device[data-device="SW20"]').getByText('ports on the back').waitFor();
    const d = await call(page, 'get', `/api/devices/${s.sw.id}`);
    assert.equal(d.placement.u, 28);
    assert.equal(d.placement.reversed, true);
    await page.locator('.rack-device[data-device="SW20"]').click();
    await page.getByRole('button', { name: 'Turn around' }).click();
    await portOn(page, 'SW20', '1').waitFor();
  });

  test('rack page: with the keyboard', async (page) => {
    await openRack(page);
    await page.locator('.rack-device[data-device="PP01"] .rack-device-name-area').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-port')), '01');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-port')), '02');
    await page.keyboard.press('Enter');
    await page.locator('aside').getByText('Port 02', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.locator('aside').getByText('Port 02', { exact: true }).waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-port')), '02');
  });

  test('rack page: find, zoom and phone width', async (page) => {
    await openRack(page);
    await page.getByLabel('Find in this rack').fill('sw20');
    await page.getByText('1 device found').waitFor();
    assert.equal(await page.locator('.rack-device.dim').count(), 1);
    await page.getByLabel('Find in this rack').fill('');
    const width = () => page.locator('.rack-drawing').evaluate((e) => e.getBoundingClientRect().width);
    const before = await width();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    assert.ok((await width()) > before);
    await page.getByRole('button', { name: 'Fit' }).click();
    assert.ok(Math.abs((await width()) - before) < 2);

    await page.setViewportSize({ width: 390, height: 844 });
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const scrolls = await page.locator('.rack-scroll').evaluate((e) => e.scrollWidth > e.clientWidth);
    await portOn(page, 'SW20', '1').click();
    await page.locator('aside').getByText('Port 1', { exact: true }).waitFor();
    const inView = await page.locator('aside').getByText('Port 1', { exact: true }).evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    await snap(page, 'rack-phone');
    await page.setViewportSize({ width: 1360, height: 860 });
    assert.ok(fits, 'the page scrolls sideways');
    assert.ok(scrolls, 'the drawing scrolls in its own box');
    assert.ok(inView, 'the port panel is on screen');
  });

  test('rack page: tapping a free port on a phone opens that port', async (page) => {
    const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: await page.context().storageState() });
    try {
      const phone = await context.newPage();
      await openRack(phone);
      for (const [device, port] of [['PP01', '03'], ['SW20', '2'], ['SW20', '1'], ['PP01', '02']]) {
        await portOn(phone, device, port).tap();
        await phone.locator('aside').getByText(`Port ${port}`, { exact: true }).waitFor({ timeout: 3000 });
        await phone.locator('aside').getByRole('button', { name: 'Close' }).tap();
      }
    } finally {
      await context.close();
    }
  });

  test('rack page: pointing never moves the drawing, and a lost drag moves nothing', async (page) => {
    await openRack(page);
    const top = () => page.locator('.rack-drawing').evaluate((e) => e.getBoundingClientRect().top + document.querySelector('.content').scrollTop);
    await page.setViewportSize({ width: 1000, height: 860 });
    const before = await top();
    await portOn(page, 'SW20', '1').hover();
    assert.equal(await top(), before);
    await page.setViewportSize({ width: 1360, height: 860 });
    // Released outside the window: the next move comes with no button held.
    const b = await page.locator('.rack-device[data-device="SW20"] .rack-device-title').boundingBox();
    await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      const fire = (type, dy, buttons) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y + dy }));
      fire('pointerdown', 0, 1);
      fire('pointermove', 60, 0);
    }, [b.x + 5, b.y + 5]);
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.rack-ghost').count(), 0);
  });

  test('rack page: Escape in a dialog leaves the panel open', async (page) => {
    await openRack(page);
    await portOn(page, 'SW20', '2').click();
    await page.locator('aside').getByRole('button', { name: 'Connect a cable' }).click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.equal(await page.locator('aside').getByText('Port 2', { exact: true }).count(), 1);
  });

  test('rack page: people who can only look get no buttons to change things', async (page) => {
    // The server decides who may edit; the page follows what it says.
    const url = new RegExp(`/api/racks/${s.rack}$`);
    await page.route(url, async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, json: { ...(await r.json()), can_edit: false } });
    });
    await openRack(page);
    await portOn(page, 'SW20', '1').click();
    const panel = page.locator('aside');
    await panel.locator('.trace').waitFor();
    for (const name of ['Unplug', 'Connect a cable', 'Connect']) assert.equal(await panel.getByRole('button', { name, exact: true }).count(), 0, name);
    await page.locator('.rack-device[data-device="SW20"] .rack-device-title').click();
    await panel.getByRole('link', { name: 'Open device' }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Turn around' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: /Add a device at/ }).count(), 0);
    await page.unroute(url);
  });

  test('a full rack of 48-port devices answers quickly, front, back and with all cables', async (page) => {
    const room = (await call(page, 'get', `/api/projects/${s.pid}/places`)).find((p) => p.kind === 'room' && p.path.endsWith('/SR1'));
    const rack = (await call(page, 'post', `/api/rooms/${room.id}/racks`, { code: 'RK48', name: 'Full rack', u_height: 24 })).id;
    const templates = (await call(page, 'get', `/api/projects/${s.pid}/templates`));
    const t = (key) => (templates.templates ?? templates).find((x) => x.builtin_key === key).id;
    const made = [];
    for (const [i, kind] of ['p', 's', 'p', 's', 's', 'p', 's', 's', 'p'].entries()) {
      const d = await call(page, 'post', `/api/projects/${s.pid}/devices`, {
        device_type: kind === 's' ? 'switch' : 'patch_panel', name: `${kind === 's' ? 'Switch' : 'Panel'} ${i + 1}`,
        template_id: t(kind === 's' ? 'switch-48' : 'patch-panel-48'), placement: { type: 'rack', rack_id: rack, u: 20 - i },
      });
      made.push({ kind, ports: (await call(page, 'get', `/api/devices/${d.id}/ports`)).ports.filter((p) => p.medium === 'copper') });
    }
    const sw = made.filter((m) => m.kind === 's');
    for (let i = 0; i < 24; i++)
      await call(page, 'post', '/api/connections', { kind: 'patch', a: { port_id: sw[i % 5].ports[i * 2].id }, b: { port_id: sw[(i + 1) % 5].ports[i * 2 + 1].id } });
    await page.goto(`${base}/p/${s.pid}/racks/${rack}`);
    await page.locator('[data-port]').nth(400).waitFor();
    const slowest = await page.evaluate(async () => {
      const ports = [...document.querySelectorAll('[data-port]')].filter((_, i) => i % 40 === 0);
      let max = 0;
      for (const p of ports) {
        const before = document.querySelector('.rack-summary').textContent;
        const t0 = performance.now();
        p.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
        while (document.querySelector('.rack-summary').textContent === before) {
          await new Promise(requestAnimationFrame);
          if (performance.now() - t0 > 2000) break;
        }
        max = Math.max(max, performance.now() - t0);
      }
      return max;
    });
    assert.ok(slowest < 100, `slowest answer to pointing: ${slowest.toFixed(0)} ms`);
    await snap(page, 'rack-full');
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.locator('[data-device] [data-port="1"][data-use="used"]').first().hover();
    await snap(page, 'rack-wide');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.locator('[data-device] [data-port="1"][data-use="used"]').first().hover();
    await snap(page, 'rack-close');
    await page.getByRole('button', { name: 'Fit' }).click();
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.getByRole('button', { name: 'All', exact: true }).click();
    assert.equal(await page.locator('[data-cable]').count(), 24);
    await snap(page, 'rack-full-all');
    await back(page);
    await page.locator('[data-port="PSU1"]').first().waitFor();
    await snap(page, 'rack-full-back');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.getByRole('button', { name: 'Front', exact: true }).click();
    await snap(page, 'rack-full-dark');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

    // Leave the project as the next tests expect it.
    await call(page, 'delete', `/api/racks/${rack}`, { confirm_code: 'RK48', devices: 'delete' });
    const left = (await call(page, 'get', `/api/devices/${s.sw.id}/ports`)).ports.find((p) => p.code === '1').front;
    await call(page, 'delete', `/api/connections/${left.connection_id}`);
  });
}
