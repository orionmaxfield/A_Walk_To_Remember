// POST /api/steps — a walker's phone sends daily step totals. No sign-in cookie: the
//   request carries that walker's private step key (Settings > Step sync) as
//   "Authorization: Bearer <key>", an "X-Stroll-Key" header, or "key" in the JSON body.
//   Body: see parseDays in ../lib/steps.js. Only today and the six days before it
//   (Denver time) are kept; each day sent REPLACES what was stored for that day, so a
//   missed evening fills in on the next send and nothing is ever counted twice.
// GET  /api/steps — (signed in) your own totals for the You tab.

import { ensureStepTables, sha256Hex, parseDays, todayIndex, dayIndexOf, dayString, json, STEP_GOAL, SYNC_WINDOW_DAYS } from '../lib/steps.js';

export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  let body = null;
  try { body = JSON.parse(raw); } catch (e) { /* plain text lines are fine too */ }

  const auth = request.headers.get('Authorization') || '';
  const key = (auth.match(/^Bearer\s+(\S+)/i) || [])[1] || request.headers.get('X-Stroll-Key') || (body && typeof body.key === 'string' ? body.key : '');
  if (!key || key.length < 20) return json({ error: 'Missing step key.' }, 401);

  await ensureStepTables(env);
  const owner = await env.DB.prepare(`SELECT user_id FROM step_keys WHERE key_hash = ?`).bind(await sha256Hex(key.trim())).first();
  if (!owner) return json({ error: 'That step key is not recognized. Make a new one in Stroll, Settings, Step sync.' }, 401);

  const days = parseDays(body, raw);
  const today = todayIndex();
  const saved = [], skipped = [];
  const statements = [];
  for (const date of Object.keys(days).sort()) {
    const [y, m, d] = date.split('-').map(Number);
    const idx = dayIndexOf(y, m, d);
    if (idx > today || idx <= today - SYNC_WINDOW_DAYS) { skipped.push(date); continue; }
    saved.push({ date, steps: days[date] });
    statements.push(env.DB.prepare(
      `INSERT INTO step_days (user_id, day, steps) VALUES (?, ?, ?)
       ON CONFLICT (user_id, day) DO UPDATE SET steps = excluded.steps, updated_at = datetime('now')`
    ).bind(owner.user_id, date, days[date]));
  }
  if (!saved.length && !skipped.length) return json({ error: 'No days found. Send lines like "2026-12-08 8123".' }, 400);
  statements.push(env.DB.prepare(`UPDATE step_keys SET last_used_at = datetime('now') WHERE user_id = ?`).bind(owner.user_id));
  await env.DB.batch(statements);
  return json({ ok: true, saved, skipped });
}

export async function onRequestGet({ env, data }) {
  if (!data.user) return json({ error: 'Not signed in.' }, 401);
  await ensureStepTables(env);
  const today = todayIndex();
  const [keyRow, recent, all] = await env.DB.batch([
    env.DB.prepare(`SELECT created_at, last_used_at FROM step_keys WHERE user_id = ?`).bind(data.user.id),
    env.DB.prepare(`SELECT day, steps FROM step_days WHERE user_id = ? AND day >= ? ORDER BY day`).bind(data.user.id, dayString(today - 29)),
    env.DB.prepare(`SELECT COUNT(*) AS days, COALESCE(SUM(steps), 0) AS total, COALESCE(MAX(steps), 0) AS best,
                           COALESCE(SUM(CASE WHEN steps >= ${STEP_GOAL} THEN 1 ELSE 0 END), 0) AS goalDays
                      FROM step_days WHERE user_id = ?`).bind(data.user.id),
  ]);
  const byDay = Object.fromEntries(recent.results.map((r) => [r.day, r.steps]));
  const week = [];
  for (let i = today - 6; i <= today; i++) { const date = dayString(i); week.push({ date, steps: byDay[date] ?? null }); }
  const known = week.filter((d) => d.steps !== null);
  const done = known.filter((d) => d.date !== dayString(today)); // today is still in progress
  const k = keyRow.results[0];
  const a = all.results[0] || {};
  return json({
    connected: Boolean(k),
    lastSync: k ? k.last_used_at : null,
    goal: STEP_GOAL,
    today: byDay[dayString(today)] ?? null,
    week,
    weekAverage: done.length ? Math.round(done.reduce((s, d) => s + d.steps, 0) / done.length) : null,
    weekGoalDays: known.filter((d) => d.steps >= STEP_GOAL).length,
    allTime: { days: a.days || 0, total: a.total || 0, best: a.best || 0, goalDays: a.goalDays || 0 },
  });
}
