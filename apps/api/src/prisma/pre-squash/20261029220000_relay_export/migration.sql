-- Whether the relative's message also carries the full export, sealed under the opening code.
-- Additive: one column with a default, dropped to undo it.
ALTER TABLE "Relay" ADD COLUMN "withExport" BOOLEAN NOT NULL DEFAULT false;
