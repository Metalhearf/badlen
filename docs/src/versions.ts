// The repository's own manifest, one level above this Astro project, imported rather than
// read at run time, for the reason src/structuredData.ts gives: the bundler inlines it,
// and a `readFileSync` on a path relative to this module resolves against the bundle's
// own directory once the build has moved it.
import pkg from '../../package.json';

/**
 * The toolchain versions the pages quote, taken from the manifest that pins them.
 *
 * A version typed into a page is a claim nothing checks, and these two move on a schedule
 * of their own: a pnpm bump edits `packageManager` and leaves every sentence that copied
 * it behind, spelled as convincingly as the day it was true. So the two pages that tell a
 * reader what to install read them from here. What is left written by hand elsewhere in
 * the documentation, a database image inside a command the reader runs, is held against
 * its own source by apps/api/src/common/doc-versions.test.ts.
 */

/** The oldest Node the repository accepts, without the `>=` of the range. */
export const NODE_MIN = pkg.engines.node.replace(/^\D*/, '');

/** The pnpm the repository pins, without the package name. */
export const PNPM_VERSION = pkg.packageManager.replace(/^pnpm@/, '');
