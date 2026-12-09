// POST   /api/steps/key — (signed in) make your private step key. It is shown once;
//                         only its fingerprint is stored. Making a new one replaces the old.
// DELETE /api/steps/key — turn step sync off (the key stops working; saved days stay).

import { ensureStepTables, sha256Hex, newKey, json } from '../../lib/steps.js';

export async function onRequestPost({ env, data }) {
  if (!data.user) return json({ error: 'Not signed in.' }, 401);
  await ensureStepTables(env);
  const key = newKey();
  await env.DB.prepare(
    `INSERT INTO step_keys (user_id, key_hash) VALUES (?, ?)
     ON CONFLICT (user_id) DO UPDATE SET key_hash = excluded.key_hash, created_at = datetime('now'), last_used_at = NULL`
  ).bind(data.user.id, await sha256Hex(key)).run();
  return json({ ok: true, key });
}

export async function onRequestDelete({ env, data }) {
  if (!data.user) return json({ error: 'Not signed in.' }, 401);
  await ensureStepTables(env);
  await env.DB.prepare(`DELETE FROM step_keys WHERE user_id = ?`).bind(data.user.id).run();
  return json({ ok: true });
}
