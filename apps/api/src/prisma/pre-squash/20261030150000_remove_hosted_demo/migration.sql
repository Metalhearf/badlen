-- The hosted demonstration is gone: an instance no longer seeds the demo account, so one left
-- from it is an account anyone can enter with the published demo / demo. Only rows flagged
-- isDemo go, with what they own; a development stack seeds a fresh one at its next start.
DELETE FROM "User" WHERE "isDemo" = true;
DELETE FROM "AppSetting" WHERE "key" = 'demo_enabled';
