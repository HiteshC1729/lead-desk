import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.js';
import { startTestServer, addUser, migrateUpTo } from './helpers.js';

test('notes written before migration 003 still show their text', async (ctx) => {
  const db = openDb(':memory:');
  migrateUpTo(db, '002_notes.sql');
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  db.exec(`
    INSERT INTO leads (id, name, email, message) VALUES (1, 'A', 'a@mail.example', 'Hi');
    INSERT INTO notes (lead_id, author_id, body) VALUES (1, 1, 'Old note');
  `);

  // Production has already run 003. A note added since then has different text in content.
  migrateUpTo(db, '003_notes_content.sql');
  db.exec("INSERT INTO notes (lead_id, author_id, body, content) VALUES (1, 1, 'plain', 'formatted')");

  const t = await startTestServer({ db }); // applies the remaining migrations
  ctx.after(() => t.close());
  const { body } = await t.request('/api/leads/1', { userId: 1 });
  assert.deepEqual(body.notes.map((n) => n.text).sort(), ['Old note', 'formatted']);
});

test('sample notes from npm run seed have text', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-'));
  ctx.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'seed.db');
  execFileSync(process.execPath, ['server/seed.js'], { env: { ...process.env, DB_PATH: path }, stdio: 'pipe' });

  const db = openDb(path);
  const { total, empty } = db.prepare('SELECT COUNT(*) AS total, SUM(content IS NULL) AS empty FROM notes').get();
  db.close();
  assert.ok(total > 0);
  assert.equal(empty, 0);
});
