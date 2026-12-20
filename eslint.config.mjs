// ESLint flat config (ESLint 10 / Next 16).
//
// Why this file exists: package.json carried `"lint": "next lint"`, but Next 16
// removed the `next lint` subcommand entirely — `next --help` lists only build,
// dev and start. The script therefore failed with "Invalid project directory
// provided, no such directory: .../lint", because Next parsed "lint" as a
// positional directory argument. There was also no ESLint package, binary or
// config anywhere in the repo, so this project had no working linter at all.
//
// eslint-config-next follows the matching Next.js 16 version declared in
// package.json and ships flat-config-ready entrypoints.

import next from 'eslint-config-next';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';

const nextConfigs = Array.isArray( next ) ? next : [ next ];
const nextCoreConfigs = Array.isArray( nextCoreWebVitals ) ? nextCoreWebVitals : [ nextCoreWebVitals ];
const reactHooksPlugin = [ ...nextConfigs, ...nextCoreConfigs ]
  .map( config => config.plugins?.[ 'react-hooks' ] )
  .find( Boolean );

const config = [
  {
    // Generated, vendored and non-source output. Linting these produces noise
    // and, for .next/, is actively misleading since it is compiler output.
    ignores: [
      '.next/**',
      // Generated, untracked vendor assets (.gitignore: public/vendor/pdfjs, mattercount-ocr).
      'public/vendor/**',
      'out/**',
      'node_modules/**',
      '.venv/**',
      'coverage/**',
      'ios/**',
      'android/**',
      '.amplify/**',
      'amplify_outputs.json',
      '**/__pycache__/**',
      // ESLint flat config does NOT read .gitignore, and .scratch/ is the agent scratch
      // directory .gitignore sanctions ("Kept inside the workspace on purpose"). So a
      // throwaway .cjs measurement probe left there is linted like source, and because
      // eslint-config-next's config objects do not match a bare .cjs file, the react-hooks
      // plugin is out of scope for it and the whole run dies before linting anything:
      //
      //   A configuration object specifies rule "react-hooks/set-state-in-effect", but
      //   could not find plugin "react-hooks".
      //
      // That message names the plugin and the rule, which is the one place the fault is
      // NOT - it sent this session checking next, eslint-config-next and
      // eslint-plugin-react-hooks versions before the actual cause turned up. `npm run
      // lint` went from 0 errors to a hard config failure purely because a scratch file
      // existed, and `npx eslint src/components/Footer.tsx` passed the whole time.
      // Measured: removing the probes restored 0 errors / 182 warnings exactly.
      '.scratch/**',
      // NOTE: there was a 'docs/reference/**' ignore here for a vendored copy of a vendor's
      // Next.js headless examples. That tree has been deleted, so the ignore went
      // with it rather than being left behind as inert config.
      //
      // DO NOT re-add a blanket ignore if you vendor reference code again. That is what
      // hid the real problem last time: the tree was excluded from ESLint and tsc, so it
      // looked handled - but CodeQL still scans the whole repository, and it raised a
      // high-severity "clear text storage of sensitive information" alert on the vendor
      // demo's localStorage OAuth write, which then blocked a pull request on code that
      // was never built or shipped. Lint/type exclusions do not make third-party code
      // invisible to security scanning.
    ],
  },
  ...nextConfigs,
  ...nextCoreConfigs,
  {
    // Preserve the warning severity for local reports. The PR warning cap and
    // per-file budget both reject any new set-state-in-effect finding.
    name: 'wecare/react-compiler-advisory',
    // Flat config does not inherit plugin registrations from earlier config objects.
    // Reuse the exact plugin instance eslint-config-next already loaded, avoiding a
    // duplicate dependency and keeping package-lock.json untouched.
    plugins: reactHooksPlugin ? { 'react-hooks': reactHooksPlugin } : {},
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  // ── No native browser dialogs ─────────────────────────────────────────────────────
  //
  // This object must stay the last entry of this array. It is
  // deliberately NOT part of the 'wecare/react-compiler-advisory' block above: that block's
  // own comment ends "this block should be deleted rather than extended", so a gate living
  // inside it would silently disappear the day React Compiler is enabled.
  //
  // WHY A LINT RULE AND NOT A GREP. `confirm` means three different things in this codebase
  // - the DOM global, the useConfirm hook, and a local useCallback at
  // src/components/security/TotpSetup.tsx:221 that completes TOTP enrolment.
  // `no-restricted-globals` is scope-aware: it flags only references that resolve to global
  // scope, so every `const confirm = useConfirm()` and that local function pass untouched.
  // A grep would need forty exceptions and would still break MFA setup the first time
  // someone ran a sed over its hits.
  //
  {
    name: 'wecare/no-native-dialogs',
    rules: {
      'no-restricted-globals': [ 'error',
        { name: 'alert', message: 'Use useToastContext() - src/contexts/ToastContext.tsx.' },
        { name: 'confirm', message: 'Use useConfirm() - src/contexts/ConfirmContext.tsx.' },
        { name: 'prompt', message: 'Use usePromptDialog() - src/contexts/ConfirmContext.tsx.' },
      ],
      'no-restricted-properties': [ 'error',
        { object: 'window', property: 'alert', message: 'Use useToastContext().' },
        { object: 'window', property: 'confirm', message: 'Use useConfirm().' },
        { object: 'window', property: 'prompt', message: 'Use usePromptDialog().' },
      ],
    },
  },
];

export default config;
