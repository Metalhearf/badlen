-- How the columns of this account's CSV statements map onto an operation.
ALTER TABLE "Account" ADD COLUMN "statementTemplate" JSONB;
