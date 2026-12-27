-- One form submission makes one lead. The database has to enforce this because several copies
-- of the API can receive the same submission at the same moment.
--
-- Duplicates saved before this migration are kept and marked: duplicate_of holds the id of the first copy.
ALTER TABLE leads ADD COLUMN duplicate_of INTEGER REFERENCES leads(id);

UPDATE leads SET duplicate_of = first.id
FROM (SELECT submission_id, MIN(id) AS id FROM leads WHERE submission_id <> '' GROUP BY submission_id) AS first
WHERE leads.submission_id = first.submission_id AND leads.id <> first.id;

-- Leads without a submission id (NULL or empty) are not covered.
CREATE UNIQUE INDEX leads_submission_id ON leads (submission_id)
WHERE submission_id <> '' AND duplicate_of IS NULL;
