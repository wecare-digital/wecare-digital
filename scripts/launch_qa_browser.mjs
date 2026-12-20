import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Firefox on macOS resolves its application support directory via Core Foundation,
// even when Playwright supplies a fresh browser profile. Keep both inside QA.
export async function launchQaBrowser(browserType, options = {}) {
  if (process.platform !== 'darwin' || browserType.name() !== 'firefox') {
    return browserType.launch(options);
  }
  const home = await mkdtemp(join(tmpdir(), 'wecare-firefox-'));
  const cleanup = async () => {
    // macOS adds deny-delete ACLs to Downloads and Library inside a new home.
    // Limit removal to this process's temporary tree. Never follow symlinks.
    await promisify(execFile)('/bin/chmod', ['-R', '-P', '-N', home]);
    await rm(home, { recursive: true, force: true, maxRetries: 3 });
  };
  try {
    const browser = await browserType.launch({
      ...options,
      env: { ...(options.env ?? process.env), HOME: home, CFFIXED_USER_HOME: home },
    });
    browser.once('disconnected', () => cleanup().catch(error => {
      console.error('Firefox QA cleanup failed', error);
      process.exitCode = 1;
    }));
    return browser;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
