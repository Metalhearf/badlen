-- The safety cushion is funded by one account, so the rows written before that keep
-- their first linked account and let the others go.
--
-- First, and not "the largest of them": the value of an account is a computed figure,
-- holdings priced by the valuation service, and no expression here can rebuild it. The
-- first id is the account the reader ticked first, which is the order they themselves
-- produced. The accounts dropped here are not lost: they simply stop funding the
-- cushion and become free for a goal again, which is the rule this makes easier to hold.
UPDATE "Goal"
SET "accountIds" = "accountIds"[1:1]
WHERE "kind" = 'cushion' AND cardinality("accountIds") > 1;
