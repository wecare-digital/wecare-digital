/**
 * Capacitor Native Integration - WECARE.DIGITAL
 *
 * Initializes all native plugins (push, splash, status bar, haptics,
 * deep links, keyboard) when running inside a Capacitor shell.
 * Safe no-op on web.
 */

import { Capacitor } from '@capacitor/core';
import { App, type URLOpenListenerEvent } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { PushNotifications } from '@capacitor/push-notifications';
import { Browser } from '@capacitor/browser';
import { publicNativeDestination, closePublicNativeOverlay } from './publicNativeDestination';

/* ── Helpers ── */
const isNative = () => Capacitor.isNativePlatform();
const isIOS = () => Capacitor.getPlatform() === 'ios';
const isAndroid = () => Capacitor.getPlatform() === 'android';

/* ── Push Notifications ── */
/**
 * Where this device stands on notifications. 'unsupported' is the web, or a shell whose
 * plugin cannot answer; 'prompt' covers Android's 'prompt-with-rationale' too, because the
 * opt-in control's own explanation IS the rationale.
 */
export type PushPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

/*
 * One set of listeners per app session, whichever path arms push first - the silent launch
 * check or the user's opt-in tap. A second addListener would deliver every token twice.
 * The sinks are module state so the later caller's callbacks are the ones used.
 */
let pushListenersAdded = false;
let pushTokenSink: (token: string) => void = () => {};
let pushNotificationSink: (data: unknown) => void = () => {};

/**
 * Listeners first, THEN register() - the order Capacitor documents, so the 'registration'
 * event cannot fire before anything is listening. Only ever called once permission is granted.
 * Payloads are not logged: a notification can carry customer names or message text.
 */
async function armPush(onToken: (token: string) => void, onNotification: (data: unknown) => void) {
  pushTokenSink = onToken;
  pushNotificationSink = onNotification;
  if (!pushListenersAdded) {
    pushListenersAdded = true;
    void PushNotifications.addListener('registration', (token) => {
      // The token itself is not logged: it addresses this device for pushes.
      console.log('[Push] Registered');
      pushTokenSink(token.value);
    });
    void PushNotifications.addListener('registrationError', (err) => {
      console.error('[Push] Registration error:', err.error);
    });
    void PushNotifications.addListener('pushNotificationReceived', (notification) => {
      pushNotificationSink(notification);
    });
    void PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      pushNotificationSink(action.notification);
    });
  }
  await PushNotifications.register();
}

/**
 * Arm push for a device that ALREADY granted notification permission. Never prompts.
 *
 * This runs from _app.tsx's mount effect, i.e. on every launch of BOTH native shells, before
 * anyone has signed in or tapped anything. It used to call requestPermissions(), which put the
 * OS notification prompt in front of every first launch - including the public WECARE.DIGITAL
 * shell, whose visitors have no staff session and so can never complete POST /push/register.
 * .kiro/steering/00-common.md requires a prompt to follow a clear user action and an explanation,
 * and never to appear on load.
 *
 * checkPermissions() reads the state without showing anything, so a device that granted earlier
 * keeps registering exactly as before. Asking a device that has not been asked is the job of
 * requestPushPermission() below, called only from the explained opt-in in the Workspace profile
 * menu (src/components/PushOptIn.tsx).
 */
async function initPushNotifications(
  onToken: (token: string) => void,
  onNotification: (data: unknown) => void,
) {
  if (!isNative()) return;
  if ((await pushPermissionState()) !== 'granted') return;
  await armPush(onToken, onNotification);
}

/** Read the permission state without showing anything. */
export async function pushPermissionState(): Promise<PushPermission> {
  if (!isNative()) return 'unsupported';
  try {
    const { receive } = await PushNotifications.checkPermissions();
    if (receive === 'granted') return 'granted';
    if (receive === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

/**
 * Show the OS notification prompt. ONLY call this from a user's explicit tap on a control that
 * has already explained why - never on load, and never again after 'denied' (iOS will not show
 * the prompt twice anyway, and asking in a loop is what the steering file forbids).
 */
export async function requestPushPermission(
  onToken: (token: string, platform: 'ios' | 'android') => void,
): Promise<PushPermission> {
  if (!isNative()) return 'unsupported';
  const platform: 'ios' | 'android' = isIOS() ? 'ios' : 'android';
  let receive: string;
  try {
    ({ receive } = await PushNotifications.requestPermissions());
  } catch {
    return 'unsupported';
  }
  if (receive !== 'granted') return receive === 'denied' ? 'denied' : 'prompt';
  await armPush((token) => onToken(token, platform), () => {});
  return 'granted';
}

/* ── Status Bar ── */
/** True when a #rgb / #rrggbb colour is light enough that dark status-bar icons are needed. */
export function isLightColor(hex: string): boolean {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6;
}
/**
 * `Style.Dark` means LIGHT icons (for a dark bar); `Style.Light` means DARK icons. On Android 15+
 * (edge-to-edge) the page itself shows behind the bar and setBackgroundColor is ignored, so the icon
 * colour must follow the shell background: a white public shell with light icons is invisible.
 */
async function configureStatusBar(backgroundColor = '#1a1a1a') {
  if (!isNative()) return;
  // iOS keeps its dark-green bar with light icons (config backgroundColor), so only Android follows the shell colour.
  const dark = isAndroid() ? !isLightColor(backgroundColor) : true;
  await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
  if (isAndroid()) {
    await StatusBar.setBackgroundColor({ color: backgroundColor }).catch(() => {});
  }
}

/* ── Splash Screen ── */
async function hideSplash() {
  if (!isNative()) return;
  await SplashScreen.hide({ fadeOutDuration: 300 });
}

/* ── Haptics ── */



/* ── External Browser ── */
export async function openExternal(url: string) {
  if (isNative()) {
    await Browser.open({ url, presentationStyle: 'popover' });
  } else {
    window.open(url, '_blank', 'noopener');
  }
}

/* ── Deep Links ── */
function initDeepLinks(navigate: (path: string) => void) {
  if (!isNative()) return;

  App.addListener('appUrlOpen', (event: URLOpenListenerEvent) => {
    // Handle wecare:// scheme and universal links. Rewritten onto the apex, which is
    // the host Amplify serves; retired legacy frontend host was retired and only 301'd here.
    let url: URL;
    try {
      url = new URL(event.url
        .replace('wecare://', 'https://wecare.digital/')
      );
    } catch {
      return;
    }
    // Short links use the canonical apex path only.
    const isApexShortLink =
      url.hostname === 'wecare.digital'
      && /^\/r\/.+/.test(url.pathname);

    if (isApexShortLink) {
      const code = url.pathname.replace(/^\/r\//, '');
      if (code) navigate(`/ws/operations/communications?view=manage&section=links&opened=${encodeURIComponent(code)}`);
      return;
    }
    const path = url.pathname;
    if (path) navigate(path);
  });
}

async function initPublicDeepLinks(navigate: (path: string) => void) {
  const startup = new Set<string>();
  let starting = true;
  const open = (raw: string) => {
    const path = publicNativeDestination(raw);
    if (!path || (starting && startup.has(path))) return;
    if (starting) startup.add(path);
    navigate(path);
  };
  await App.addListener('appUrlOpen', (event: URLOpenListenerEvent) => open(event.url));
  try {
    const launch = await App.getLaunchUrl();
    if (launch?.url) open(launch.url);
  } finally {
    starting = false;
    startup.clear();
  }
}

/* ── Back Button (Android) ── */
function initBackButton(goBack: () => void, publicShell = false) {
  if (!isAndroid()) return;

  App.addListener('backButton', ({ canGoBack }) => {
    if (publicShell && closePublicNativeOverlay(document)) return;
    if (canGoBack) {
      goBack();
    } else {
      App.exitApp();
    }
  });
}

/* ── Master Init ── */
interface InitCapacitorOptions {
  push: (path: string) => void;
  back: () => void;
  /**
   * Called with the device's native push token (FCM on Android, APNs on iOS) when the device has
   * already granted notification permission and registration succeeds - launch never prompts.
   * The caller forwards it to the backend
   * (POST /push/register) so it can create the SNS platform endpoint. Optional: omit it and
   * push is simply not initialised (the previous behaviour). It lives in _app.tsx rather than
   * here so this module stays free of the API client — the token-to-backend hop needs the
   * authenticated fetch, and keeping that dependency out of the native-init module avoids
   * pulling the whole client into the plugin layer.
   */
  onPushToken?: (token: string, platform: 'ios' | 'android') => void;
  /** Called when a push notification is received or tapped (optional). */
  onPushNotification?: (data: unknown) => void;
  /** Android status-bar background for this shell. Internal CRM keeps green; public app uses white. */
  statusBarBackground?: string;
}

export async function initCapacitor(opts: InitCapacitorOptions) {
  if (!isNative()) return;

  await configureStatusBar(opts.statusBarBackground || '#1a1a1a');
  await hideSplash().catch(() => {});
  const info = await App.getInfo().catch(() => undefined);
  const staffShell = info?.id === 'wecare.digital' || info?.id === 'digital.wecare.stackcrm';
  const publicShell = !staffShell && info?.name === 'WECARE.DIGITAL' && !!info.id;
  if (publicShell) await initPublicDeepLinks((path) => opts.push(path)).catch(() => {});
  else if (staffShell) initDeepLinks((path) => opts.push(path));
  initBackButton(() => opts.back(), publicShell);
  // Native keyboard resize is configured by Capacitor. No empty bridge listeners.
  // Consumers may opt into keyboard events when they actually need callbacks.

  // Push: only armed when the caller supplies a token sink, and only for a device that already
  // granted permission - initPushNotifications never shows the OS prompt (see its note).
  if (opts.onPushToken) {
    const platform: 'ios' | 'android' = isIOS() ? 'ios' : 'android';
    await initPushNotifications(
      (token) => opts.onPushToken!(token, platform),
      (data) => opts.onPushNotification?.(data),
    );
  }
}
