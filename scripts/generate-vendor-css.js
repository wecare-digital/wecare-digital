#!/usr/bin/env node
/**
 * Copy `@aws-amplify/ui-react`'s stylesheet into `public/vendor/` so it can be loaded by
 * a <link> on the authenticated routes INSTEAD of being bundled into the global CSS that
 * every public page downloads.
 *
 * WHY THIS EXISTS - the measurement, not a hunch
 * ---------------------------------------------
 * `_app.tsx` used to `import '@aws-amplify/ui-react/styles.css'`. In the pages router a
 * global CSS import is unconditional: it lands in the `data-n-g` bundle on EVERY route. The
 * built file is 310 kB minified, and it was the largest single asset on the home page -
 * larger than any JavaScript chunk.
 *
 * Chrome's CSS rule-usage tracker (CSS.startRuleUsageTracking, via
 * `tools/browser/lhcheck.js`'s sibling measurement) says that of that 310 kB, a public page
 * applies exactly SEVEN rules:
 *
 *   *{box-sizing:border-box}
 *   html,[data-amplify-theme]{font-family:var(--amplify-fonts-default-static)}
 *   html,[data-amplify-theme]{font-family:var(--amplify-fonts-default-variable)}   (@supports)
 *   :root,[data-amplify-theme]{--amplify-…}            the design-token block
 *   body{text-rendering:optimizespeed;min-height:100vh;line-height:…}
 *   input,button,textarea,select{font:inherit}
 *
 * Everything else styles Authenticator, Accordion, AIConversation, Autocomplete … components
 * that exist only behind the sign-in. `src/styles/amplify-base.css` now carries the handful
 * of base declarations that were doing real work, and the component stylesheet loads only
 * where the components do.
 *
 * WHY A COPY RATHER THAN A SECOND GLOBAL IMPORT
 * --------------------------------------------
 * Next refuses a global CSS import from anywhere but the custom App, so there is no
 * "import it in the auth component" option. A file under `public/` served through a <link>
 * is the export-mode equivalent, and `_app.tsx` emits that <link> only in the branch that
 * renders the Authenticator.
 *
 * ORDER IS PRESERVED, AND THAT IS WHY THE <link> GOES IN next/head.
 * The stylesheet used to be FIRST in the cascade, so `src/styles/*.css` overrode it - five
 * `.amplify-button--primary` rules in `inner-ux.css` depend on winning that tie. In the
 * exported head, `data-next-head` tags render BEFORE the `data-n-g` stylesheet links
 * (verified in `out/workspace/index.html`), so a next/head <link> keeps Amplify ahead of our
 * bundle exactly as the import did.
 *
 * NOT COMMITTED, BY DESIGN. The output is gitignored and regenerated on every build, so it
 * cannot drift from the installed version the way a checked-in vendor copy would. The URL is
 * stable rather than content-hashed because an Amplify deploy invalidates the distribution.
 */

import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdirSync, copyFileSync, cpSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require_ = createRequire( import.meta.url );
const root = dirname( dirname( fileURLToPath( import.meta.url ) ) );

/**
 * Resolved through `require.resolve` rather than by joining `node_modules/…`, so a hoisted,
 * nested or pnpm-linked install all work and a missing dependency fails HERE with the name
 * of the package instead of as an absent file later.
 */
const SOURCE = require_.resolve( '@aws-amplify/ui-react/styles.css' );
const DEST_DIR = join( root, 'public', 'vendor' );
const DEST = join( DEST_DIR, 'amplify-ui.css' );

mkdirSync( DEST_DIR, { recursive: true } );
copyFileSync( SOURCE, DEST );

const kb = Math.round( statSync( DEST ).size / 1024 );
console.log( `vendor-css: @aws-amplify/ui-react/styles.css (${kb} kB) -> public/vendor/amplify-ui.css` );
console.log( '  loaded by <link> on the authenticated routes only; public routes get the generated public variant' );
require_('./generate-global-css.cjs').writeGlobalStyles(root);

// Keep the private Vault PDF parser and its same-origin worker/fonts at one version.
const pdfRoot=dirname(require_.resolve('pdfjs-dist/package.json'));
// Remove only regenerated assets, so an older unversioned worker cannot ship.
rmSync(join(DEST_DIR,'pdfjs'),{recursive:true,force:true});
const pdfVersion=require_('pdfjs-dist/package.json').version;
const pdfDest=join(DEST_DIR,'pdfjs',pdfVersion);
mkdirSync(pdfDest,{recursive:true});
copyFileSync(join(pdfRoot,'legacy','build','pdf.worker.min.mjs'),join(pdfDest,'pdf.worker.min.mjs'));
// The static viewer never loads pdf.sandbox or executes PDF JavaScript.
// Publish only its decoder assets, excluding the unused QuickJS evaluator.
for(const folder of ['cmaps','standard_fonts','wasm'])cpSync(join(pdfRoot,folder),join(pdfDest,folder),{recursive:true,filter:src=>!['quickjs-eval.js','quickjs-eval.wasm'].includes(basename(src))});
console.log('vendor-pdf: matching PDF worker, fonts and decoders copied for private browser previews');

const ocrAssets=spawnSync(process.execPath,[join(root,'scripts','generate-mattercount-ocr.mjs')],{stdio:'inherit'});
if(ocrAssets.status!==0)throw Error('Local OCR asset generation failed.');
