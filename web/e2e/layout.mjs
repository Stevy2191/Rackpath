// The port layout editor. Runs after places.mjs: signed in, project ACME, room SR1.
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

export default function (test, { base, shots, allow: ctxAllow }) {
  const snap = async (page, name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }));
  const s = {};
  const call = async (page, method, path, data) => {
    const r = await page.request[method](base + path, data ? { data } : undefined);
    assert.ok(r.ok(), `${method} ${path}: ${r.status()} ${await r.text()}`);
    return r.status() === 204 ? null : r.json();
  };
  const block = (page, face, name) => page.locator(`.layout-block[data-face="${face}"]`).filter({ has: page.locator(`[data-code="${name}"]`) });
  const openRack = async (page) => {
    await page.goto(`${base}/p/${s.pid}/racks/${s.rack}`);
    await page.locator('.rack-drawing .rack-device').first().waitFor();
  };
  const editor = async (page, d) => {
    await page.goto(`${base}/p/${s.pid}/devices/${d.id}/layout`);
    await page.locator('.layout-block').first().waitFor();
  };
  const ports = async (page, d) => (await call(page, 'get', `/api/devices/${d.id}/ports`)).ports.map((p) => [p.id, p.code, !!p.front]);
  const saved = (page) => page.getByText('Layout saved').last().waitFor();
  const save = (page) => page.getByRole('button', { name: 'Save', exact: true });

  test('port layout: make some switches', async (page) => {
    s.pid = (await call(page, 'get', '/api/projects')).find((p) => p.code === 'ACME').id;
    const room = (await call(page, 'get', `/api/projects/${s.pid}/places`)).find((p) => p.kind === 'room' && p.path.endsWith('/SR1'));
    s.rack = (await call(page, 'post', `/api/rooms/${room.id}/racks`, { code: 'RK60', u_height: 12 })).id;
    const templates = (await call(page, 'get', `/api/projects/${s.pid}/templates`)).templates;
    const t = (key) => templates.find((x) => x.builtin_key === key).id;
    const dev = (code, u, template_id) => call(page, 'post', `/api/projects/${s.pid}/devices`, { device_type: 'switch', code, placement: { type: 'rack', rack_id: s.rack, u }, template_id });
    s.a = await dev('SW60', 10, t('switch-24'));
    s.b = await dev('SW61', 8, t('switch-24'));
    s.big = await dev('SW62', 6, t('switch-48'));
    s.plain = await dev('SW63', 4);
    await call(page, 'post', `/api/devices/${s.plain.id}/ports/bulk`, { count: 8 });
    const p = async (d, code) => (await call(page, 'get', `/api/devices/${d.id}/ports`)).ports.find((x) => x.code === code).id;
    await call(page, 'post', '/api/connections', { kind: 'patch', a: { port_id: await p(s.a, '21') }, b: { port_id: await p(s.b, '1') } });
    await call(page, 'post', '/api/connections', { kind: 'patch', a: { port_id: await p(s.plain, '3') }, b: { port_id: await p(s.b, '2') } });
  });

  test('port layout: drag the power socket to the front', async (page) => {
    const before = await ports(page, s.a);
    await openRack(page);
    await page.locator('.rack-device[data-device="SW60"] .rack-device-title').click();
    await page.locator('aside').getByRole('link', { name: 'Edit port layout' }).click();
    await page.getByText('It never changes the device itself').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true);
    await block(page, 'rear', 'PSU1').scrollIntoViewIfNeeded();
    const from = await block(page, 'rear', 'PSU1').boundingBox();
    const front = await page.locator('.layout-face[data-face="front"]').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x, front.y + 40, { steps: 6 });
    await page.mouse.move(from.x, front.y + front.height / 4, { steps: 3 });
    await page.mouse.up();
    await block(page, 'front', 'PSU1').waitFor();
    await snap(page, 'layout-editor');
    await page.getByLabel(/Just this one/).check();
    await save(page).click();
    await saved(page);
    await page.locator('.rack-device[data-device="SW60"] .rack-port[data-port="PSU1"]').waitFor();
    assert.deepEqual(await ports(page, s.a), before);
    // The other one of the model is as it was.
    assert.equal(await page.locator('.rack-device[data-device="SW61"] .rack-port[data-port="PSU1"]').count(), 0);
  });

  test('port layout: with the keyboard and buttons, on all devices like it', async (page) => {
    await editor(page, s.b);
    await block(page, 'rear', 'PSU1').focus();
    await page.keyboard.press('Enter');
    const side = page.getByRole('group', { name: 'Side of the device' });
    await side.getByRole('button', { name: 'Front' }).focus();
    await page.keyboard.press('Enter');
    await block(page, 'front', 'PSU1').waitFor();
    // Arrow keys move the block one place; Undo takes it back.
    const at = () => block(page, 'front', 'PSU1').boundingBox().then((x) => x.x);
    const was = await at();
    await block(page, 'front', 'PSU1').focus();
    await page.keyboard.press('ArrowLeft');
    assert.ok(was - (await at()) > 5);
    await page.getByRole('button', { name: 'Undo' }).click();
    // Undo also deselects it, which makes its outline a little thinner.
    assert.ok(Math.abs((await at()) - was) < 1);
    await save(page).focus();
    await page.keyboard.press('Enter');
    await saved(page);
    const d = await call(page, 'get', `/api/devices/${s.b.id}/layout`);
    assert.equal(d.template.port_groups.find((g) => g.prefix === 'PSU').face, 'front');
  });

  test('port layout: removing a cabled port asks first', async (page) => {
    const before = await ports(page, s.a);
    await editor(page, s.a);
    await block(page, 'front', '21').click();
    await page.getByLabel('How many ports').fill('20');
    await page.getByLabel('How many ports').press('Enter');
    const warning = page.getByRole('region', { name: 'What would be removed' });
    await warning.getByText('21, 22, 23, 24').waitFor();
    assert.match(await warning.innerText(), /SW61/);
    await snap(page, 'layout-warning');
    await save(page).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByText('21, 22, 23, 24').waitFor();
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    assert.deepEqual(await ports(page, s.a), before);
    await save(page).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove them and save' }).click();
    await saved(page);
    assert.equal((await ports(page, s.a)).length, before.length - 4);
  });

  test('port layout: overlapping blocks can’t be saved', async (page) => {
    await editor(page, s.big);
    await page.getByRole('button', { name: 'Fibre', exact: true }).click();
    const b = block(page, 'front', 'X5');
    await b.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
    await page.getByText('Two blocks overlap. Move one before you save.').waitFor();
    assert.equal(await save(page).isDisabled(), true);
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByText('Two blocks overlap').waitFor({ state: 'detached' });
    assert.equal(await save(page).isDisabled(), false);
  });

  test('port layout: leaving with changes asks first', async (page) => {
    await page.goto(`${base}/p/${s.pid}/devices/${s.big.id}?tab=ports`);
    await page.getByRole('link', { name: 'Edit port layout' }).click();
    await page.getByRole('button', { name: 'Fibre', exact: true }).click();
    await page.locator('.rail-nav a').first().click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('button', { name: 'Keep editing' }).click();
    assert.match(page.url(), /\/layout$/);
    await page.goBack();
    await page.getByRole('dialog').getByRole('button', { name: 'Leave without saving' }).click();
    await page.waitForURL(/\?tab=ports$/);
    assert.equal((await ports(page, s.big)).length, 54);
  });

  test('port layout: a device without a template', async (page) => {
    const before = await ports(page, s.plain);
    await page.goto(`${base}/p/${s.pid}/devices/${s.plain.id}?tab=ports`);
    await page.getByRole('link', { name: 'Edit port layout' }).click();
    await block(page, 'front', '3').waitFor();
    await page.getByRole('button', { name: 'Power', exact: true }).click();
    await block(page, 'rear', 'PSU1').waitFor();
    await save(page).click();
    await saved(page);
    const after = await ports(page, s.plain);
    assert.deepEqual(after.slice(0, 8), before);
    assert.equal(after[8][1], 'PSU1');
  });

  test('port layout: start from a common layout', async (page) => {
    await editor(page, s.plain);
    await page.getByLabel('Start from a common layout').selectOption(await page.locator('optgroup[label="Built in"] option').filter({ hasText: 'Switch, 24 ports' }).getAttribute('value'));
    await block(page, 'front', '24').waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();
    await block(page, 'front', '24').waitFor({ state: 'detached' });
    assert.equal(await save(page).isDisabled(), true);
  });

  test('port layout: a failed check doesn’t block saving, and fields and Undo stay true', async (page) => {
    await editor(page, s.plain);
    const count = page.getByLabel('How many ports');
    await block(page, 'front', '3').click();
    for (const v of ['0', '2.5']) {
      await count.fill(v);
      await count.press('Enter');
      assert.equal(await count.inputValue(), '8');
    }
    await page.getByRole('button', { name: 'Remove this block' }).click();
    await block(page, 'rear', 'PSU1').click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await block(page, 'front', '3').waitFor();
    assert.equal(await page.locator('.layout-block.selected').count(), 0);
    // The server can't be reached for the check after this change.
    const dry = `**/api/devices/${s.plain.id}/layout?dry_run=true`;
    await page.route(dry, (r) => r.fulfill({ status: 503, json: { error: 'busy' } }));
    ctxAllow(/dry_run/);
    await block(page, 'front', '3').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForResponse(/dry_run/);
    await page.waitForTimeout(100);
    assert.equal(await save(page).isDisabled(), false);
    await page.unroute(dry);
    await save(page).click();
    await saved(page);
  });

  test('port layout: at phone width, light and dark', async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await editor(page, s.a);
    await block(page, 'front', '1').click();
    await page.getByLabel('How many ports').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page itself must not scroll sideways');
    await snap(page, 'layout-phone');
    await page.setViewportSize({ width: 1360, height: 860 });
    await editor(page, s.a);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await block(page, 'front', '1').click();
    await page.getByText('More options').click();
    await snap(page, 'layout-dark');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  });

  test('port layout: people who can only look get no button', async (page) => {
    const only = (body) => ({ ...body, can_edit: false });
    await page.route(`**/api/devices/${s.a.id}/layout`, async (r) => r.fulfill({ json: only(await (await r.fetch()).json()) }));
    await editor(page, s.a);
    await page.getByText('You can look at this layout but not change it.').waitFor();
    assert.equal(await save(page).count(), 0);
    await page.unroute(`**/api/devices/${s.a.id}/layout`);
    await call(page, 'delete', `/api/racks/${s.rack}`, { confirm_code: 'RK60', devices: 'delete' });
  });
}
