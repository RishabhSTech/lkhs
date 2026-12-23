-- Merges duplicate guest profiles into one profile per person.
--
-- Two profiles are the same person when their names match once case and
-- extra spaces are ignored (the same rule src/lib/guests/match.ts uses for
-- guests without an email or phone), and they don't disagree: at most one
-- email, one phone number (by its last 10 digits) and one site login across
-- the group. Groups that disagree are left alone. Placeholder names like
-- "Guest" are never merged.
--
-- The profile kept is the one with a site login, then one with an email or
-- phone, then the one with the most bookings, then the oldest. Bookings,
-- messages, reviews and wishlist entries move to it, it gains any email or
-- phone it lacked, and the other profiles are deleted.
--
-- Everything moved or deleted is copied into the guest_merge_backup schema
-- first, so the merge can be undone. Runs as one transaction.
--
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f scripts/merge-duplicate-guests.sql

BEGIN;

CREATE TEMP TABLE guest_keys ON COMMIT DROP AS
SELECT
  g.id,
  lower(regexp_replace(trim(g.name), '\s+', ' ', 'g')) AS name_key,
  lower(trim(g.email)) AS email_key,
  nullif(right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 10), '') AS phone_key,
  g."userId",
  g."createdAt",
  (SELECT count(*) FROM "Reservation" r WHERE r."guestId" = g.id) AS bookings
FROM "Guest" g;

CREATE TEMP TABLE merge_groups ON COMMIT DROP AS
SELECT name_key
FROM guest_keys
WHERE name_key NOT IN ('', 'guest', 'unknown', 'n/a', 'na', '-')
GROUP BY name_key
HAVING count(*) > 1
  AND count(DISTINCT email_key) <= 1
  AND count(DISTINCT phone_key) <= 1
  AND count("userId") <= 1;

CREATE TEMP TABLE guest_merge ON COMMIT DROP AS
SELECT dupe_id, keep_id FROM (
  SELECT
    k.id AS dupe_id,
    first_value(k.id) OVER (
      PARTITION BY k.name_key
      ORDER BY (k."userId" IS NOT NULL) DESC,
               (k.email_key IS NOT NULL OR k.phone_key IS NOT NULL) DESC,
               k.bookings DESC,
               k."createdAt" ASC,
               k.id ASC
    ) AS keep_id
  FROM guest_keys k
  JOIN merge_groups m USING (name_key)
) ranked
WHERE dupe_id <> keep_id;

-- Backup, for undoing the merge.
CREATE SCHEMA IF NOT EXISTS guest_merge_backup;
CREATE TABLE guest_merge_backup.merged_at_20261223 AS SELECT * FROM guest_merge;
CREATE TABLE guest_merge_backup.deleted_guests_20261223 AS
  SELECT g.* FROM "Guest" g JOIN guest_merge gm ON gm.dupe_id = g.id;
CREATE TABLE guest_merge_backup.kept_guests_before_20261223 AS
  SELECT g.* FROM "Guest" g WHERE g.id IN (SELECT keep_id FROM guest_merge);
CREATE TABLE guest_merge_backup.wishlist_20261223 AS
  SELECT w.* FROM "Wishlist" w JOIN guest_merge gm ON gm.dupe_id = w."guestId";
CREATE TABLE guest_merge_backup.moved_rows_20261223 AS
  SELECT 'Reservation'::text AS tbl, r.id, r."guestId" AS old_guest_id FROM "Reservation" r JOIN guest_merge gm ON gm.dupe_id = r."guestId"
  UNION ALL
  SELECT 'Message', m.id, m."guestId" FROM "Message" m JOIN guest_merge gm ON gm.dupe_id = m."guestId"
  UNION ALL
  SELECT 'Review', v.id, v."guestId" FROM "Review" v JOIN guest_merge gm ON gm.dupe_id = v."guestId";

-- The kept profile gains contact details it lacked. (A group has at most one
-- email, phone and login, so there is nothing to choose between.)
UPDATE "Guest" g
SET email = coalesce(g.email, s.email),
    phone = coalesce(g.phone, s.phone),
    notes = CASE
      WHEN s.notes IS NULL THEN g.notes
      WHEN g.notes IS NULL THEN s.notes
      ELSE g.notes || E'\n' || s.notes
    END,
    "updatedAt" = now()
FROM (
  SELECT gm.keep_id,
         max(d.email) AS email,
         max(d.phone) AS phone,
         string_agg(DISTINCT d.notes, E'\n') AS notes
  FROM guest_merge gm
  JOIN "Guest" d ON d.id = gm.dupe_id
  GROUP BY gm.keep_id
) s
WHERE g.id = s.keep_id;

UPDATE "Reservation" r SET "guestId" = gm.keep_id FROM guest_merge gm WHERE r."guestId" = gm.dupe_id;
UPDATE "Message" m SET "guestId" = gm.keep_id FROM guest_merge gm WHERE m."guestId" = gm.dupe_id;
UPDATE "Review" v SET "guestId" = gm.keep_id FROM guest_merge gm WHERE v."guestId" = gm.dupe_id;

-- Wishlist: one entry per guest and property.
DELETE FROM "Wishlist" w
USING guest_merge gm
WHERE w."guestId" = gm.dupe_id
  AND EXISTS (
    SELECT 1 FROM "Wishlist" k
    WHERE k."guestId" = gm.keep_id AND k."propertyId" = w."propertyId"
  );
UPDATE "Wishlist" w SET "guestId" = gm.keep_id FROM guest_merge gm WHERE w."guestId" = gm.dupe_id;

DELETE FROM "Guest" g USING guest_merge gm WHERE g.id = gm.dupe_id;

SELECT
  (SELECT count(*) FROM guest_merge) AS profiles_merged_away,
  (SELECT count(DISTINCT keep_id) FROM guest_merge) AS people_with_duplicates,
  (SELECT count(*) FROM "Guest") AS guests_now;

COMMIT;
