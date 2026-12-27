# Incidents

Each problem was reproduced on the original code before anything was changed. Each fix has a test that failed before it and passes after it. Run them all with `npm test`.

| # | Problem | Cause in one line | Test |
|---|---|---|---|
| 1 | Late-night leads missing from the summary | The day started at the server's midnight, not India's | `test/digest.test.js` |
| 2 | "Leads today" drops to zero | The count was kept in memory, and each copy of the API has its own | `test/stats.test.js` |
| 3 | Leads list is slow | One or two extra queries for every lead | `test/lead-list.test.js` |
| 4 | Manager sees another team's leads | Managers got the admin rule, and two routes had no check | `test/access.test.js` |
| 5 | Notes are empty | Migration 003 copied nothing | `test/notes.test.js` |
| 6 | Double leads and emails | The server ignored the form's submission id | `test/duplicates.test.js` |

## 1. Late-night leads are missing from the summary

**How I found it.** I saved five leads across one Indian day and ran the summary twice. With the server's time zone set to IST it found all five. Set to UTC, it found two: everything before 5:30 AM IST was missing.

**Cause.** `digest.js` built the start of the day as `T00:00:00` with no time zone, so it meant midnight on the server. The end of the day did have `+05:30`. The README said the Mumbai server clock is in IST, but [AWS sets Lambda's time zone to UTC by default](https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html), whatever the region. So the day started at 5:30 AM IST. Leads from midnight to 5:30 AM were in no summary at all, because the one before had already ended at midnight. A laptop in India hides the bug.

**Fix.** The start of the day now has `+05:30` too. I also corrected the README line. The test runs with the server in UTC, India and New York.

**Not recovered.** Summaries already sent are not sent again. The missed leads are still in the database and the leads list.

## 2. "Leads today" drops back to zero

**How I found it.** I started two copies of the API on one database and saved three leads through the first. The first copy said 3, the second said 0, and a newly started one said 0.

**Cause.** The count was a variable in memory. Lambda runs several copies and shuts idle ones down, so the number depended on which copy answered. A laptop runs one copy, so it looked fine there. The variable also reset at the server's midnight, which is 5:30 AM IST, and only when a new lead arrived.

**Fix.** The number is now counted from the `leads` table for the current day in India, using the same day calculation as the summary.

## 3. The leads list is slow

**How I found it.** I counted the queries for the 400 sample leads and added the 10 ms per query that the README gives for production: 669 queries, 6.9 seconds.

**Cause.** After loading the leads, the code ran one more query per lead for the note count, and another for the owner's name if it had one. Locally a query takes almost no time, so nobody noticed.

**Fix.** One query now joins the owner and the note count. The same request takes 2 queries (one is the user check) and 57 ms. The response was byte-for-byte the same as before for all five sample users. The test checks that 50 leads need no more queries than one lead.

## 4. A manager can see another team's leads

**How I found it.** I tried every sample user on every lead route. Both managers saw both teams in the list. Any user, even a member, could also open or add a note to any lead by changing the id in the address.

**Cause.** There were two gaps:

- `access.js` gave managers the same "everything" rule as admins, although its own comment says "every lead in their team".
- Opening a lead and adding a note never used the access rules at all.

**Fix.** Managers are limited to their team, and all three routes use the same rule. A lead you may not see answers "404 not found", so the reply doesn't reveal that it exists. The test checks five users against five leads on all three routes.

## 5. Notes show up empty

**How I found it.** I built a database as it was before migration 003, added a note, then ran 003. The text was still in the old `body` column, but the new `content` column, which the app reads, was empty. No text was lost.

**Cause.** Migration 003 copies the text only `WHERE content IS NOT NULL`. The column had just been added, so it was empty on every row and nothing was copied. It should have said `IS NULL`.

**Fix.** 003 has already run in production, so editing it would do nothing there. New migration `004` copies `body` into `content` where `content` is empty, and leaves notes written since then alone. `npm run seed` also filled only `body`, so sample notes looked empty too. That is fixed as well.

**Take care.** 003 says `body` will be dropped later. That must not happen before 004 has run, because `body` holds the only copy of the old notes.

## 6. Double leads and double thank-you messages

**How I found it.** I sent the same form submission three times at once, like someone tapping Send again on a slow phone. It made three leads and three emails.

**Cause.** The form already sends the same `submission_id` for every tap. The server stored it but never checked it. It also sent the email before saving the lead, so a repeat had been emailed before anything could stop it.

**Fix.**

- Migration `005` adds a unique index on `submission_id`. The rule has to be in the database: with several copies of the API, two could both check, find nothing and both save.
- The server saves first and emails second. Only the request that creates the lead sends the email. A repeat gets a normal success reply with the first lead's id.

I also ran two real server processes on one database and sent 40 submissions four times each. That made exactly 40 leads and 40 emails.

**Existing duplicates.** The index can't be created while old rows share an id. Nothing is deleted: later copies are marked in a new `duplicate_of` column that points to the first one. They still show in the list and the counts, so the team can decide what to do with them.

**Limits.**

- If the email fails after the lead is saved, the visitor sees an error and a second tap won't send the email. I chose this because losing a thank-you is better than losing a lead.
- Leads sent without a `submission_id` can't be matched, so they are all kept.

## Putting this live

Run `npm run migrate` once, then deploy the new code straight after. In between, the old code would answer a repeated tap with an error and still send the second email.

## One change outside the six problems

`npm test` failed on Node 22 and 24 before I changed anything. Those versions treat `test/` in `node --test test/` as a file to run. The script now uses `test/**/*.test.js`, in its own commit.

## Other issues I noticed but did not change

Most serious first.

1. **The summary route is open to anyone.** `POST /api/internal/digest` needs no sign-in. It returns names and emails of leads from both teams, and each call emails the sales head. It needs a secret shared with the scheduler.
2. **There is no real sign-in.** The server trusts the `x-user-id` header, so anyone can act as the admin. The fix for problem 4 only holds once there is a real login. `/api/users` and `/api/stats` are open too.
3. **The public form has no spam protection or length limits**, and it emails any address typed into it.
4. **Migrations run whenever a copy starts.** Two copies starting together could run the same one, and one would crash. Running them once per release is safer.
5. **The summary can be sent twice** if the scheduler retries.
6. **Local servers can answer "database is locked"** when two processes write to one SQLite file at once. The original code does this too. A `busy_timeout` setting would help.
7. **The Send button stays active while sending.** Repeats are now harmless, but disabling it would be clearer for visitors.
8. **The leads list has no pages.** It loads every lead, so it will slow down again with many thousands.
9. **There are no indexes on `leads.created_at` or `notes.lead_id`.** This is fine at a few hundred leads.
