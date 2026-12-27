import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

const originalTZ = process.env.TZ;

function addLead(db, name, istTime) {
  db.prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)').run(
    name,
    `${name}@mail.example`,
    'Hi',
    new Date(`${istTime}+05:30`).toISOString(),
  );
}

// Lambda runs in UTC, a developer's laptop in IST. The summary must be the same on both.
for (const tz of ['UTC', 'Asia/Kolkata', 'America/New_York']) {
  test(`summary covers the whole IST day when the server is in ${tz}`, async () => {
    process.env.TZ = tz;
    const t = await startTestServer({ clock: () => new Date('2026-12-21T09:00:00+05:30') });
    try {
      addLead(t.db, 'day-before', '2026-12-19T23:59:59.999');
      addLead(t.db, 'midnight', '2026-12-20T00:00:00.000');
      addLead(t.db, 'late-night', '2026-12-20T02:00:00.000');
      addLead(t.db, 'last-moment', '2026-12-20T23:59:59.999');
      addLead(t.db, 'today', '2026-12-21T00:00:00.000');

      const res = await t.request('/api/internal/digest', { method: 'POST' });
      assert.equal(res.body.date, '2026-12-20');
      assert.deepEqual(
        res.body.leads.map((l) => l.name),
        ['midnight', 'late-night', 'last-moment'],
      );
    } finally {
      await t.close();
      if (originalTZ === undefined) delete process.env.TZ;
      else process.env.TZ = originalTZ;
    }
  });
}
