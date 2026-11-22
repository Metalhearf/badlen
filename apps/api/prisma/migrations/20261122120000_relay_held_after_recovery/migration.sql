-- Existing relays keep NULL: none is held until the next password change or sign-out of the others.
ALTER TABLE "Relay" ADD COLUMN "heldAt" TIMESTAMP(3);
