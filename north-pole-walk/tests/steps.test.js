// Step sync: a phone sends daily step totals with a private key. The last 7 days are
// kept, a resend replaces the day, a wrong key is refused, and the Team tab shows them.
// The page check needs Playwright (npm i --no-save playwright); without it, it is skipped.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.STROLL_TEST_URL || 'http://localhost:8797';
const cookie = (who) => ({ Cookie: 'session=' + who.repeat(64) });

// Calendar days in Denver, the app's clock. day(0) is today, day(-1) yesterday.
function day(offset) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day + offset)).toISOString().slice(0, 10);
}
const call = (path, method, headers, body) => fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) })
  .then(async (r) => ({ status: r.status, body: await r.json() }));
const send = (key, body, headers = {}) => call('/api/steps', 'POST', { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers }, body);

test('no key, or a wrong key, is refused; totals need a sign-in', async () => {
  assert.equal((await send(null, { days: [{ date: day(0), steps: 5 }] })).status, 401);
  assert.equal((await send('stroll_' + '0'.repeat(48), { days: [{ date: day(0), steps: 5 }] })).status, 401);
  assert.equal((await call('/api/steps', 'GET', {})).status, 401);
  assert.equal((await call('/api/steps/key', 'POST', {})).status, 401);
});

test('the last 7 days are saved, older and future days are skipped, a resend replaces the day', async () => {
  const { key } = (await call('/api/steps/key', 'POST', cookie('a'))).body;
  assert.match(key, /^stroll_[a-f0-9]{48}$/);

  // what the Shortcut sends: one "date steps" line per day, in a JSON field
  const lines = [];
  for (let i = -8; i <= 1; i++) lines.push(`${day(i)} ${10000 + i * 500}`);
  const first = await send(null, { key, data: lines.join('\n') });
  assert.equal(first.status, 200);
  assert.equal(first.body.saved.length, 7, 'today and the six days before it');
  assert.deepEqual(first.body.skipped.sort(), [day(-8), day(-7), day(1)].sort());

  const again = await send(key, { days: [{ date: day(-1), steps: 12345 }, { date: day(0), steps: 4321 }] });
  assert.equal(again.status, 200);
  const mine = (await call('/api/steps', 'GET', cookie('a'))).body;
  assert.equal(mine.connected, true);
  assert.equal(mine.today, 4321);
  assert.equal(mine.week.length, 7);
  assert.equal(mine.week[5].steps, 12345, 'yesterday was replaced, not added to');
  assert.equal(mine.week[0].steps, 7000, 'six days ago kept its first value');
  assert.equal(mine.allTime.days, 7, 'one row per day');

  // other accepted shapes: a header key with a date map, and plain text lines
  assert.equal((await send(null, { days: { [day(-2)]: 9001 } }, { 'X-Stroll-Key': key })).status, 200);
  assert.equal((await send(key, `${day(-3)},8,002\n`, { 'Content-Type': 'text/plain' })).body.saved[0].steps, 8002);

  // another walker sees none of it
  assert.equal((await call('/api/steps', 'GET', cookie('b'))).body.allTime.days, 0);
});

test('a new key retires the old one, and turning it off stops sends', async () => {
  const old = (await call('/api/steps/key', 'POST', cookie('b'))).body.key;
  const fresh = (await call('/api/steps/key', 'POST', cookie('b'))).body.key;
  assert.notEqual(old, fresh);
  assert.equal((await send(old, { days: [{ date: day(0), steps: 1 }] })).status, 401);
  assert.equal((await send(fresh, { days: [{ date: day(0), steps: 1 }] })).status, 200);
  await call('/api/steps/key', 'DELETE', cookie('b'));
  assert.equal((await send(fresh, { days: [{ date: day(0), steps: 2 }] })).status, 401);
});

test('the rest of the app still answers, and the shortcut file is served', async () => {
  assert.equal((await call('/api/me', 'GET', cookie('a'))).body.user.id, 'test-a');
  assert.equal((await call('/api/journey?team=team-office', 'GET', cookie('a'))).status, 200);
  const r = await fetch(BASE + '/stroll-steps.shortcut');
  assert.equal(r.status, 200);
  assert.ok((await r.arrayBuffer()).byteLength > 5000);
});

let playwright = null;
try { playwright = require('playwright'); } catch (e) { /* page check skipped */ }

test('the Team tab shows the Steps card and makes a key', { skip: !playwright }, async () => {
  const browser = await playwright.chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addCookies([{ name: 'session', value: 'a'.repeat(64), domain: 'localhost', path: '/' }]);
    const page = await ctx.newPage();
    const errors = [];
    const IGNORE = /gis|GSI_LOGGER|accounts\.google|favicon|google|Failed to load resource/i;
    page.on('pageerror', (e) => { if (!IGNORE.test(e.message)) errors.push(e.message); });
    page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(m.text().slice(0, 200)); });
    await page.goto(BASE + '/');
    await page.click('[data-tab="team"]');
    await page.waitForSelector('.steps-card .step-week', { timeout: 15000 });
    const card = await page.$eval('.steps-card', (e) => e.innerText);
    assert.match(card, /4,321/, 'today on the card');
    assert.match(card, /10,000/, 'the goal is named');
    assert.equal(await page.$$eval('.steps-card .step-week li', (l) => l.length), 7);
    assert.equal(await page.$$eval('.steps-card .step-week li.met', (l) => l.length), 1, 'only yesterday reached 10,000');
    if (process.env.STROLL_SHOT) await page.locator('.steps-card').screenshot({ path: process.env.STROLL_SHOT + '-week.png' });

    page.on('dialog', (d) => d.accept());
    await page.click('[data-action="steps-key-create"]');
    await page.waitForSelector('[data-step-key]', { timeout: 10000 });
    assert.match(await page.$eval('[data-step-key]', (e) => e.textContent), /^stroll_[a-f0-9]{48}$/);
    assert.equal(await page.$eval('.step-howto a', (a) => a.getAttribute('href')), '/stroll-steps.shortcut');
    if (process.env.STROLL_SHOT) await page.locator('.steps-card').screenshot({ path: process.env.STROLL_SHOT + '-key.png' });
    // the other tabs still draw
    for (const tab of ['journey', 'log', 'awards']) { await page.click(`[data-tab="${tab}"]`); await page.waitForTimeout(400); }
    assert.deepEqual(errors, [], 'console errors: ' + errors.join(' | '));
  } finally { await browser.close(); }
});
