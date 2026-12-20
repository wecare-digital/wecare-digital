'use strict';
const { watchFile, unwatchFile } = require('node:fs');
const { join, resolve } = require('node:path');
const { spawn } = require('node:child_process');

// Poll the exact inputs (including imported tokens), not the generated public
// files. Polling also handles editors that replace files with atomic renames.
function watchGlobalCss(root, sources, regenerate, {
  interval = 250, debounce = 100,
  onError = error => console.error('global-css development rebuild failed:', error.message),
} = {}) {
  const paths = sources.map(name => join(root, 'src', 'styles', name));
  let timer;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try { regenerate(root); }
      catch (error) { onError(error); }
    }, debounce);
  };
  for (const path of paths) watchFile(path, { interval, persistent: false }, changed);
  // watchFile takes its first stat asynchronously. A save between predev
  // and that first stat becomes the baseline and produces no change event.
  // Reconcile once after registration, coalescing any immediate saves.
  changed();
  return () => {
    clearTimeout(timer);
    for (const path of paths) unwatchFile(path, changed);
  };
}

if (require.main === module) {
  const root = resolve(__dirname, '..');
  const { ORDER, writeGlobalStyles } = require('./generate-global-css.cjs');
  // npm predev has already created all vendor assets. Register watches before
  // Next starts and refresh both variants on subsequent source changes.
  const stop = watchGlobalCss(root, [...ORDER, 'tokens.css'], root => writeGlobalStyles(root, undefined, {versioned:false}));
  const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'dev', ...process.argv.slice(2)], {
    cwd: root, stdio: 'inherit',
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stop(); child.kill(signal); });
  child.once('error', error => { stop(); console.error(error); process.exitCode = 1; });
  child.once('exit', (code, signal) => {
    stop();
    process.exitCode = code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1);
  });
}
module.exports = { watchGlobalCss };
