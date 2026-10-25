import { registerHooks } from 'node:module';

/**
 * Lets a script `import()` the repository's own TypeScript: Node strips types but stops at
 * an extensionless relative import, so the hook adds `.ts`. Only after Node failed as
 * written: sharp imports its own `package.json`, which must not become `package.json.ts`.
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
