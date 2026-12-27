import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

// Who should be able to see each lead. The rules are in server/lib/access.js.
const LEADS = [
  { id: 1, team: 'sales', owner: null, seenBy: ['admin', 'salesManager', 'salesMember'] },
  { id: 2, team: 'sales', owner: 2, seenBy: ['admin', 'salesManager'] },
  { id: 3, team: 'sales', owner: 4, seenBy: ['admin', 'salesManager', 'salesMember'] },
  { id: 4, team: 'accounts', owner: null, seenBy: ['admin', 'accountsManager', 'accountsMember'] },
  { id: 5, team: 'accounts', owner: 3, seenBy: ['admin', 'accountsManager'] },
];
const USERS = {
  admin: { id: 1, role: 'admin', team: 'sales' },
  salesManager: { id: 2, role: 'manager', team: 'sales' },
  accountsManager: { id: 3, role: 'manager', team: 'accounts' },
  salesMember: { id: 4, role: 'member', team: 'sales' },
  accountsMember: { id: 5, role: 'member', team: 'accounts' },
};

async function setup(ctx) {
  const t = await startTestServer();
  ctx.after(() => t.close());
  for (const user of Object.values(USERS)) addUser(t.db, user);
  const add = t.db.prepare("INSERT INTO leads (id, name, email, message, team, owner_id) VALUES (?, 'A', 'a@mail.example', 'Hi', ?, ?)");
  for (const lead of LEADS) add.run(lead.id, lead.team, lead.owner);
  return t;
}

for (const [who, user] of Object.entries(USERS)) {
  const allowed = LEADS.filter((l) => l.seenBy.includes(who)).map((l) => l.id);

  test(`${who} lists, opens and adds notes only to leads they may see`, async (ctx) => {
    const t = await setup(ctx);

    const list = await t.request('/api/leads', { userId: user.id });
    assert.deepEqual(list.body.map((l) => l.id).sort(), allowed, 'list');

    const opened = [];
    const noted = [];
    for (const { id } of LEADS) {
      const lead = await t.request(`/api/leads/${id}`, { userId: user.id });
      if (lead.status === 200) opened.push(id);
      else assert.deepEqual(lead, { status: 404, body: { error: 'Lead not found' } });

      const note = await t.request(`/api/leads/${id}/notes`, { method: 'POST', userId: user.id, body: { text: 'Hi' } });
      if (note.status === 201) noted.push(id);
    }
    assert.deepEqual(opened, allowed, 'open');
    assert.deepEqual(noted, allowed, 'add note');
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, allowed.length);
  });
}
