import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { startTestServer, addUser, migrateUpTo } from './helpers.js';

const enquiry = { name: 'Test Person', email: 'test@mail.example', message: 'Hello' };
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('tapping Send several times makes one lead and one email, across API copies', async (ctx) => {
  const a = await startTestServer();
  ctx.after(() => a.close());
  const b = await startTestServer({ db: a.db });
  ctx.after(() => b.close());

  const body = { ...enquiry, submission_id: 'one-submission' };
  const taps = [a, b, a, b].map((copy) => copy.request('/api/leads', { method: 'POST', body }));
  const replies = await Promise.all(taps);
  replies.push(await b.request('/api/leads', { method: 'POST', body })); // a late retry

  assert.equal(count(a.db, 'leads'), 1);
  assert.equal(count(a.db, 'outbox'), 1);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 200, 200, 200, 201]);
  assert.deepEqual(new Set(replies.map((r) => r.body.id)).size, 1);
});

test('separate enquiries are all kept, with or without a submission id', async (ctx) => {
  const t = await startTestServer();
  ctx.after(() => t.close());
  for (const submission_id of ['first', 'second', undefined, undefined, '', '']) {
    const res = await t.request('/api/leads', { method: 'POST', body: { ...enquiry, submission_id } });
    assert.equal(res.status, 201);
  }
  assert.equal(count(t.db, 'leads'), 6);
  assert.equal(count(t.db, 'outbox'), 6);
});

test('duplicates already in the database are marked, not deleted, and new taps are still caught', async (ctx) => {
  const db = openDb(':memory:');
  migrateUpTo(db, '003_notes_content.sql');
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  db.exec(`
    INSERT INTO leads (id, name, email, message, submission_id) VALUES
      (1, 'A', 'a@mail.example', 'Hi', 'twice'),
      (2, 'A', 'a@mail.example', 'Hi', 'twice'),
      (3, 'B', 'b@mail.example', 'Hi', 'once'),
      (4, 'C', 'c@mail.example', 'Hi', NULL),
      (5, 'D', 'd@mail.example', 'Hi', NULL),
      (6, 'E', 'e@mail.example', 'Hi', ''),
      (7, 'F', 'f@mail.example', 'Hi', ''),
      (8, 'A', 'a@mail.example', 'Hi', 'twice');
  `);

  const t = await startTestServer({ db }); // applies the remaining migrations
  ctx.after(() => t.close());
  const { body: leads } = await t.request('/api/leads', { userId: 1 });
  const marks = leads.map((l) => [l.id, l.duplicate_of]).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(marks, [[1, null], [2, 1], [3, null], [4, null], [5, null], [6, null], [7, null], [8, 1]]);

  const retry = await t.request('/api/leads', { method: 'POST', body: { ...enquiry, submission_id: 'twice' } });
  assert.deepEqual(retry, { status: 200, body: { id: 1 } });
  assert.equal(count(db, 'leads'), 8);
  assert.equal(count(db, 'outbox'), 0);
});
