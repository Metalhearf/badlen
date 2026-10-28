/**
 * Who is reading, for code that is not a component: whether it is the read-only
 * demonstration, so a write it can only lose is never sent, and which account it is, so a
 * store this browser keeps for one reader is never shown to the next. A module-level store
 * like `preferences.ts`; `AuthProvider` is the only writer.
 */
let demo = false;
let reader: string | null = null;

export function setDemoSession(value: boolean): void {
  demo = value;
}

export function isDemoSession(): boolean {
  return demo;
}

export function setReader(id: string | null): void {
  reader = id;
}

/** The signed-in account's id, or null while nobody is (or before `/auth/me` answers). */
export function currentReader(): string | null {
  return reader;
}
