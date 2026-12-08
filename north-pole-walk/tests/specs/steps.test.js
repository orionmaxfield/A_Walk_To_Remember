// Step sync: a phone sends daily step totals with a private key. The last 7 days are
// kept, a resend replaces the day, a wrong key is refused, and the You tab shows them.
const { test, after, before } = require('node:test');
const assert = require('node:assert/strict');
const { BASE, launch, pageAs, api, noErrors } = require('../helpers');

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser.close(); });

// Calendar days in Denver, the app's clock. day(0) is today, day(-1) yesterday.
function day(offset) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day + offset));
  return d.toISOString().slice(0, 10);
}
const send = (key, body, headers = {}) => fetch(BASE + '/api/steps', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

test('no key, or a wrong key, is refused', async () => {
  assert.equal((await send(null, { days: [{ date: day(0), steps: 5 }] })).status, 401);
  assert.equal((await send('stroll_' + '0'.repeat(48), { days: [{ date: day(0), steps: 5 }] })).status, 401);
  // and the totals are private: no cookie, no read
  assert.equal((await fetch(BASE + '/api/steps')).status, 401);
});

test('the last 7 days are saved, older and future days are skipped, a resend replaces the day', async () => {
  const { page, errors } = await pageAs(browser, 'a', { teamId: 'team-office' });
  await page.waitForSelector('.rhythm', { timeout: 15000 });
  const { key } = await api(page, '/api/steps/key', 'POST');
  assert.match(key, /^stroll_[a-f0-9]{48}$/);

  // what the Shortcut sends: one "date steps" line per day, in a JSON field
  const lines = [];
  for (let i = -8; i <= 1; i++) lines.push(`${day(i)} ${10000 + i * 500}`);
  const first = await send(null, { key, data: lines.join('\n') });
  assert.equal(first.status, 200);
  assert.equal(first.body.saved.length, 7, 'today and the six days before it');
  assert.deepEqual(first.body.skipped.sort(), [day(-8), day(-7), day(1)].sort());

  // the evening send was partial; the next run sends the day's real total, and a missed day fills in
  const again = await send(key, { days: [{ date: day(-1), steps: 12345 }, { date: day(0), steps: 4321 }] });
  assert.equal(again.status, 200);
  const mine = await api(page, '/api/steps');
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
  const other = await pageAs(browser, 'b', { teamId: 'team-office' });
  assert.equal((await api(other.page, '/api/steps')).allTime.days, 0);

  // the You tab shows the totals
  await page.click('[data-tab="you"]');
  await page.waitForSelector('.steps-card .step-week', { timeout: 10000 });
  const card = await page.$eval('.steps-card', (e) => e.innerText);
  assert.match(card, /4,321/, 'today on the card');
  assert.match(card, /10,000/, 'the goal is named');
  assert.equal(await page.$$eval('.steps-card .step-week li', (l) => l.length), 7);
  assert.equal(await page.$$eval('.steps-card .step-week li.met', (l) => l.length), 1, 'only yesterday reached 10,000');
  noErrors(errors);
});

test('Settings makes a key, shows it once, and a new key retires the old one', async () => {
  const { page, errors } = await pageAs(browser, 'c');
  const old = (await api(page, '/api/steps/key', 'POST')).key;
  const fresh = (await api(page, '/api/steps/key', 'POST')).key;
  assert.notEqual(old, fresh);
  assert.equal((await send(old, { days: [{ date: day(0), steps: 1 }] })).status, 401);
  assert.equal((await send(fresh, { days: [{ date: day(0), steps: 1 }] })).status, 200);
  await api(page, '/api/steps/key', 'DELETE');
  assert.equal((await send(fresh, { days: [{ date: day(0), steps: 2 }] })).status, 401);
  noErrors(errors);
});
