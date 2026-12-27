import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

const enquiry = { name: 'Test Person', email: 'test@mail.example', message: 'Hello' };

test('every copy of the API shows the same Leads today count, even a new one', async (ctx) => {
  const a = await startTestServer();
  ctx.after(() => a.close());
  const b = await startTestServer({ db: a.db });
  ctx.after(() => b.close());
  await a.request('/api/leads', { method: 'POST', body: enquiry });
  await a.request('/api/leads', { method: 'POST', body: enquiry });
  const fresh = await startTestServer({ db: a.db });
  ctx.after(() => fresh.close());

  const counts = [];
  for (const copy of [a, b, fresh]) counts.push((await copy.request('/api/stats')).body.leadsToday);
  assert.deepEqual(counts, [2, 2, 2]);
});

test('Leads today changes at midnight IST, not midnight UTC', async (ctx) => {
  let now = new Date('2026-12-20T23:50:00+05:30');
  const t = await startTestServer({ clock: () => now });
  ctx.after(() => t.close());
  const add = t.db.prepare("INSERT INTO leads (name, email, message, created_at) VALUES ('A', 'a@mail.example', 'Hi', ?)");
  add.run(new Date('2026-12-20T23:45:00+05:30').toISOString());
  add.run(new Date('2026-12-21T00:05:00+05:30').toISOString());
  add.run(new Date('2026-12-21T00:06:00+05:30').toISOString());

  assert.equal((await t.request('/api/stats')).body.leadsToday, 1);
  now = new Date('2026-12-21T00:10:00+05:30');
  assert.equal((await t.request('/api/stats')).body.leadsToday, 2);
});
