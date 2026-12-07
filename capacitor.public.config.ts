import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';

/**
 * Public customer-app shell.
 *
 * This is intentionally separate from capacitor.config.ts, which belongs to the internal
 * Stack CRM app. The requested public store identity is wcare.digital, not the
 * CRM package wecare.digital and not the website/authentication hostname.
 * Require an explicit matching environment value before preparing native projects.
 */
const appId = process.env.WECARE_PUBLIC_APP_ID;
const expectedAppId = process.env.WECARE_PUBLIC_NATIVE_QA === 'yes' ? 'digital.wecare.publicqa.ci' : 'wcare.digital';
if ( !appId || appId !== expectedAppId ) {
  throw new Error( 'WECARE_PUBLIC_APP_ID must match the selected public app identity: ' + expectedAppId );
}

const config: CapacitorConfig = {
  appId,
  appName: 'WECARE.DIGITAL',
  webDir: 'out',
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: '#ffffff',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#ffffff',
      overlaysWebView: false,
    },
    Keyboard: {
      resize: KeyboardResize.Body,
      resizeOnFullScreen: true,
    },
  },
  ios: {
    scheme: 'App',
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
    backgroundColor: '#ffffff',
  },
  android: {
    backgroundColor: '#ffffff',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
