// Step sync: daily step totals sent from a walker's phone (an iPhone Shortcut reading
// Apple Health), kept one row per walker per day. A resend for a day replaces that day.
//
// The two tables are created here on first use, so no hand-run migration is needed
// (migrations/006_step_sync.sql has the same statements for the record).

import { denver } from './awards.js';

export const STEP_GOAL = 10000;
export const SYNC_WINDOW_DAYS = 7;   // today and the six days before it (Denver time)
const MAX_STEPS_PER_DAY = 200000;

export async function ensureStepTables(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS step_days (
      user_id TEXT NOT NULL, day TEXT NOT NULL, steps INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, day))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS step_keys (
      user_id TEXT PRIMARY KEY, key_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), last_used_at TEXT)`),
  ]);
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return 'stroll_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const pad = (n) => String(n).padStart(2, '0');
export const dayIndexOf = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 86400000);
export function dayString(dayIndex) {
  const d = new Date(dayIndex * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export function todayIndex(now = Date.now()) {
  const t = denver(now);
  return dayIndexOf(t.year, t.month + 1, t.day);
}

// Accepts any of:
//   { "days": [ { "date": "2026-12-08", "steps": 8123 }, ... ] }
//   { "days": { "2026-12-08": 8123, ... } }
//   { "data": "2026-12-08 8123\n2026-12-07 10422" }   (what the Shortcut sends; a plain text body works too)
// Returns { 'YYYY-MM-DD': steps }. The same day listed twice is added together.
export function parseDays(body, rawText) {
  const pairs = [];
  const src = body && typeof body === 'object' ? body : {};
  if (Array.isArray(src.days)) for (const d of src.days) pairs.push([d && d.date, d && d.steps]);
  else if (src.days && typeof src.days === 'object') for (const k of Object.keys(src.days)) pairs.push([k, src.days[k]]);
  const text = typeof src.data === 'string' ? src.data : (!pairs.length && typeof rawText === 'string' && !rawText.trim().startsWith('{') ? rawText : '');
  for (const line of String(text).split(/[\r\n;]+/)) {
    const m = line.match(/(\d{4}-\d{2}-\d{2})(?:T[\d:.+\-Z]*)?[^\d\-]+([\d][\d,]*(?:\.\d+)?)/);
    if (m) pairs.push([m[1], m[2].replace(/,/g, '')]);
  }
  const out = {};
  for (const [date, steps] of pairs) {
    const m = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    const n = Math.round(Number(steps));
    if (!m || !Number.isFinite(n) || n < 0) continue;
    if (dayString(dayIndexOf(+m[1], +m[2], +m[3])) !== `${m[1]}-${m[2]}-${m[3]}`) continue; // not a real date
    const key = `${m[1]}-${m[2]}-${m[3]}`;
    out[key] = Math.min(MAX_STEPS_PER_DAY, (out[key] || 0) + n);
  }
  return out;
}

export function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
}
