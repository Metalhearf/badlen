import { registerHooks } from 'node:module';

/**
 * Lets a script `import()` the repository's own TypeScript instead of a copy of it.
 *
 * Node strips the types off a `.ts` file on its own and stops at the first extensionless
 * relative import, which is how this repository's TypeScript is written throughout. The
 * hook adds the extension back, and that is the whole of what a script reading the
 * product's modules needs.
 *
 * Only after Node has failed to resolve the specifier as written: a dependency reached
 * along the way asks for files of its own -- sharp reads its `package.json` through an
 * import -- and a hook that appended `.ts` on sight sent it looking for `package.json.ts`.
 */
export function readTypeScriptSources() {
  registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context);
      } catch (error) {
        if (!specifier.startsWith('.')) throw error;
        try {
          return next(`${specifier}.ts`, context);
        } catch {
          throw error;
        }
      }
    },
  });
}
