-- 003 tried to copy `body` into `content` but its WHERE clause matched no rows, so older notes look empty.
-- Copy them now. Notes that already have content are left alone.
UPDATE notes SET content = body WHERE content IS NULL;
