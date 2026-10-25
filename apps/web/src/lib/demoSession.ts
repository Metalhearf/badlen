/**
 * Whether the account being read is the read-only demonstration, for code that is not a
 * component: a write it can only lose is never sent, rather than filling the showcase's
 * console with refusals. A module-level store like `preferences.ts`; `AuthProvider` is
 * the only writer.
 */
let demo = false;

export function setDemoSession(value: boolean): void {
  demo = value;
}

export function isDemoSession(): boolean {
  return demo;
}
