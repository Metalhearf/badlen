-- Addresses are compared in lower case from now on. Two accounts that differ only by case
-- would collide on the unique index, and which one keeps the address is the operator's call.
DO $$
DECLARE
  clashes TEXT;
BEGIN
  SELECT string_agg(accounts, '; ') INTO clashes FROM (
    SELECT string_agg(format('%s <%s>', "username", "email"), ', ' ORDER BY "username") AS accounts
    FROM "User" GROUP BY lower("email") HAVING count(*) > 1
  ) AS clash;
  IF clashes IS NOT NULL THEN
    RAISE EXCEPTION 'Some accounts differ only by the case of their email address: %. Change the address of all but one of each group, then start again.', clashes;
  END IF;
END $$;

UPDATE "User" SET "email" = lower("email") WHERE "email" <> lower("email");
UPDATE "User" SET "pendingEmail" = lower("pendingEmail") WHERE "pendingEmail" <> lower("pendingEmail");
UPDATE "Relay" SET "relativeEmail" = lower("relativeEmail") WHERE "relativeEmail" <> lower("relativeEmail");
