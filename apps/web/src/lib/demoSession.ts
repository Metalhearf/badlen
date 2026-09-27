/**
 * Whether the account being read is the read-only demonstration, for code that is not a
 * component.
 *
 * The demonstration refuses every write and always will, so a write it can only lose is
 * one never to send. The visitor who discovers the project opens the console on its
 * showcase and finds it full of refusals, and each refusal is a round trip that was never
 * going to do anything.
 *
 * Decided here, before the request, rather than on the 403 that comes back: swallowing a
 * refusal after the fact still pays for the round trip, and it hides the day a write is
 * refused for a reason worth knowing about.
 *
 * A module-level store rather than context, for the reason `preferences.ts` is one: the
 * readers are plain functions nobody renders. `AuthProvider` is the only writer.
 */
let demo = false;

export function setDemoSession(value: boolean): void {
  demo = value;
}

export function isDemoSession(): boolean {
  return demo;
}
