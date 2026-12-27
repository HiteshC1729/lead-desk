import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

// Every query is a network round trip in production, so count the ones that run.
function countQueries(db) {
  const counter = { n: 0 };
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const statement = prepare(sql);
    const counted = (method) => (...args) => {
      counter.n += 1;
      return statement[method](...args);
    };
    return { get: counted('get'), all: counted('all'), run: counted('run') };
  };
  return counter;
}

test('the leads list uses the same number of queries however many leads there are', async (ctx) => {
  const t = await startTestServer();
  ctx.after(() => t.close());
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  const add = t.db.prepare("INSERT INTO leads (name, email, message, owner_id) VALUES ('A', 'a@mail.example', 'Hi', 1)");
  const counter = countQueries(t.db);

  add.run();
  assert.equal((await t.request('/api/leads', { userId: 1 })).body.length, 1);
  const forOneLead = counter.n;

  for (let i = 0; i < 49; i++) add.run();
  counter.n = 0;
  assert.equal((await t.request('/api/leads', { userId: 1 })).body.length, 50);
  assert.equal(counter.n, forOneLead);
});

test('the leads list shows the right owner and note count, newest first', async (ctx) => {
  const t = await startTestServer();
  ctx.after(() => t.close());
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  t.db.exec(`
    INSERT INTO leads (id, name, email, message, owner_id, created_at) VALUES
      (1, 'Old', 'o@mail.example', 'Hi', 1, '2026-12-20T10:00:00.000Z'),
      (2, 'New', 'n@mail.example', 'Hi', NULL, '2026-12-20T11:00:00.000Z');
    INSERT INTO notes (lead_id, author_id, body, content) VALUES (1, 1, 'a', 'a'), (1, 1, 'b', 'b');
  `);

  const { body } = await t.request('/api/leads', { userId: 1 });
  assert.deepEqual(
    body.map((l) => [l.id, l.owner_name, l.notes_count]),
    [
      [2, null, 0],
      [1, 'User 1', 2],
    ],
  );
});
