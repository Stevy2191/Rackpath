// Ready-made models. Runs after places.mjs: signed in, project ACME, room SR1.
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

export default function (test, { base, shots }) {
  const snap = async (page, name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }));
  const s = {};
  const call = async (page, method, path, data) => {
    const r = await page.request[method](base + path, data ? { data } : undefined);
    assert.ok(r.ok(), `${method} ${path}: ${r.status()} ${await r.text()}`);
    return r.json();
  };

  test('models: found by name when adding a device, with the keyboard', async (page) => {
    s.pid = (await call(page, 'get', '/api/projects')).find((p) => p.code === 'ACME').id;
    const room = (await call(page, 'get', `/api/projects/${s.pid}/places`)).find((p) => p.kind === 'room' && p.path.endsWith('/SR1'));
    s.rack = (await call(page, 'post', `/api/rooms/${room.id}/racks`, { code: 'RK70', u_height: 12 })).id;
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    await page.getByRole('button', { name: 'Add a device at U10' }).click();
    await page.getByRole('button', { name: 'A new device' }).click();
    const dlg = page.getByRole('dialog');
    const find = dlg.getByLabel('Find a model');
    await find.click();
    await dlg.getByRole('group', { name: 'Ubiquiti' }).waitFor();
    await snap(page, 'model-list');
    // Nothing is chosen before you type or use the arrow keys.
    assert.equal(await dlg.locator('[role=option][aria-selected=true]').count(), 0);
    await find.press('ArrowDown');
    assert.equal(await dlg.locator('[role=option][aria-selected=true]').count(), 1);
    await find.fill('dream machine');
    await snap(page, 'model-search');
    assert.equal(await dlg.getByRole('listbox', { name: 'Models' }).getByRole('option').count(), 3);
    // Escape closes the list, not the dialog.
    await find.press('Escape');
    assert.equal(await dlg.getByRole('listbox').count(), 0);
    await find.fill('no such thing');
    await dlg.getByText('No ready-made model by that name').waitFor();
    await find.fill('udm se');
    await find.press('Enter');
    assert.match(await find.inputValue(), /Dream Machine Special Edition/);
    assert.equal(await dlg.getByLabel('Type').evaluate((e) => e.selectedOptions[0].text), 'Router');
    assert.equal(await dlg.getByLabel('Height (U)').count(), 0);
    // Another type drops the model again.
    await dlg.getByLabel('Type').selectOption({ label: 'Switch' });
    assert.equal(await find.inputValue(), '');
    // Leaving the field: a full model name is chosen, anything else is kept as the model.
    await find.fill('USW-Pro-48');
    await find.press('Tab');
    assert.match(await find.inputValue(), /\(USW-Pro-48\)/);
    await dlg.getByRole('button', { name: 'Clear the model' }).click();
    await find.fill('Workbench 9000');
    await find.press('Tab');
    assert.equal(await find.inputValue(), '');
    assert.equal(await dlg.getByLabel('Model', { exact: true }).inputValue(), 'Workbench 9000');
    await find.fill('pro max 24');
    await dlg.getByRole('option', { name: /USW-Pro-Max-24-PoE/ }).click();
    await dlg.getByLabel('Name').fill('Upstairs');
    await page.getByRole('button', { name: 'Save' }).click();
    await dlg.waitFor({ state: 'detached' });
    const d = (await call(page, 'get', `/api/racks/${s.rack}`)).devices[0];
    assert.equal(d.model, 'USW-Pro-Max-24-PoE');
    assert.equal((await call(page, 'get', `/api/devices/${d.id}/ports`)).ports.length, 28);
    await page.locator(`.rack-device[data-device="${d.code}"] .rack-port[data-port="26"]`).waitFor();
  });

  test('models: a work switch, plain or with its uplink module', async (page) => {
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    await page.getByRole('button', { name: 'Add a device at U5' }).click();
    await page.getByRole('button', { name: 'A new device' }).click();
    const dlg = page.getByRole('dialog');
    const find = dlg.getByLabel('Find a model');
    await find.fill('c9300-48p');
    const found = dlg.getByRole('listbox', { name: 'Models' }).getByRole('option');
    assert.equal(await found.count(), 3);
    assert.match(await found.first().innerText(), /Catalyst 9300-48P \(C9300-48P\)/);
    for (const [text, model] of [['fortiswitch 2048', /FS-2048F/], ['fortigate 200f', /FG-200F/], ['WS-C4500X-16', /WS-C4500X-16SFP\+/]]) {
      await find.fill(text);
      assert.match(await found.first().innerText(), model);
    }
    await find.fill('c9300-48p 8 10g');
    await found.first().click();
    await dlg.getByLabel('Name').fill('Closet');
    await page.getByRole('button', { name: 'Save' }).click();
    await dlg.waitFor({ state: 'detached' });
    const d = (await call(page, 'get', `/api/racks/${s.rack}`)).devices.find((d) => d.name === 'Closet');
    const { ports } = await call(page, 'get', `/api/devices/${d.id}/ports`);
    assert.equal(ports.filter((p) => /^TE\d$/.test(p.code)).length, 8);
    // The two stacking connectors at the back aren't drawn as network jacks.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.locator('.rack-drawing use[href="#port-ot0"]').nth(1).waitFor();
    assert.equal(await page.locator('.rack-drawing use[href="#port-ot0"]').count(), 2);
    assert.ok((await page.request.delete(`${base}/api/devices/${d.id}`)).ok());
  });

  test('models: a device you already had is offered its layout and keeps its cables', async (page) => {
    const dev = (code, u) => call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'switch', code, manufacturer: 'Ubiquiti', model: 'USW-Pro-24-PoE', placement: { type: 'rack', rack_id: s.rack, u } });
    const [a, b] = [await dev('SW71', 6), await dev('SW72', 4)];
    for (const d of [a, b]) await call(page, 'post', `/api/devices/${d.id}/ports/bulk`, { count: 8 });
    const port = async (d) => (await call(page, 'get', `/api/devices/${d.id}/ports`)).ports.find((p) => p.code === '3');
    const before = await port(a);
    await call(page, 'post', '/api/connections', { kind: 'patch', a: { port_id: before.id }, b: { port_id: (await port(b)).id } });
    await page.goto(`${base}/p/${s.pid}/devices/${a.id}`);
    await snap(page, 'model-offer');
    await page.getByRole('link', { name: 'Use the USW-Pro-24-PoE layout?' }).click();
    await page.locator('.layout-block [data-code="26"]').waitFor();
    assert.equal((await call(page, 'get', `/api/devices/${a.id}/ports`)).ports.length, 8, 'nothing before Save');
    await snap(page, 'model-offer-editor');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Layout saved').last().waitFor();
    assert.equal((await call(page, 'get', `/api/devices/${a.id}/ports`)).ports.length, 28);
    const after = await port(a);
    assert.equal(after.id, before.id);
    assert.ok(after.front, 'its cable is still there');
    await page.goto(`${base}/p/${s.pid}/devices/${a.id}`);
    await page.getByRole('heading', { name: /SW71/ }).first().waitFor();
    assert.equal(await page.getByText('Rackpath knows the ports').count(), 0);
  });

  test('models: an offer changes only the device it was made for', async (page) => {
    const t = (await call(page, 'get', `/api/projects/${s.pid}/templates`)).templates.find((x) => x.builtin_key === 'switch-24').id;
    const dev = (code, model) => call(page, 'post', `/api/projects/${s.pid}/devices`, { template_id: t, code, manufacturer: model ? 'Ubiquiti' : 'Example', model: model ?? 'Other 24', placement: { type: 'unplaced' } });
    const [a, b] = [await dev('SW75', 'USW-Pro-24'), await dev('SW76')];
    const count = async (d) => (await call(page, 'get', `/api/devices/${d.id}/ports`)).ports.length;
    const before = await count(b);
    await page.goto(`${base}/p/${s.pid}/devices/${a.id}`);
    await page.getByRole('link', { name: 'Use the USW-Pro-24 layout?' }).click();
    await page.locator('.layout-block [data-code="USP1"]').waitFor();
    assert.equal(await page.getByLabel(/Just this one/).isChecked(), true);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const sure = page.getByRole('dialog').getByRole('button', { name: /Remove|Save/ });
    await Promise.race([sure.waitFor().then(() => sure.click()), page.getByText('Layout saved').last().waitFor()]);
    await page.getByText('Layout saved').last().waitFor();
    assert.equal(await count(a), 28);
    assert.equal(await count(b), before);
  });

  test('models: a device without a height takes the model’s', async (page) => {
    const d = await call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'nvr', code: 'NVR71', manufacturer: 'Ubiquiti', model: 'UNVR-Pro', placement: { type: 'unplaced' } });
    assert.equal(d.u_height, null);
    await page.goto(`${base}/p/${s.pid}/devices/${d.id}`);
    await page.getByRole('link', { name: 'Use the UNVR-Pro layout?' }).click();
    await page.locator('.layout-block [data-code="PSU1"]').waitFor();
    // Taking it back takes the height back too: nothing left to save.
    await page.getByRole('button', { name: 'Undo' }).click();
    assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true);
    await page.getByLabel('Start from a common layout').selectOption({ label: 'UniFi Network Video Recorder Pro (UNVR-Pro)' });
    await page.locator('.layout-block [data-code="PSU1"]').waitFor();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Layout saved').last().waitFor();
    assert.equal((await call(page, 'get', `/api/devices/${d.id}`)).u_height, 2);
  });

  test('models: too high for the device says so', async (page) => {
    const d = await call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'nvr', code: 'NVR70', manufacturer: 'Ubiquiti', model: 'UNVR-Pro', placement: { type: 'rack', rack_id: s.rack, u: 1 } });
    await page.goto(`${base}/p/${s.pid}/devices/${d.id}`);
    await page.getByRole('link', { name: 'Use the UNVR-Pro layout?' }).click();
    await page.getByText('is 2U high. Set this device’s height to that first.').waitFor();
  });
}
