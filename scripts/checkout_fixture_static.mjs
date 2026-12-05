const staticPage = new Set(['/','/shop/','/checkout/','/checkout/status/','/checkout/success/','/auth','/auth/','/orders/','/orders/request/','/elsewhere/arogya-yatra/']);
export const allowedCheckoutStatic = (url, origin) => url.origin===origin.origin && (
  // The generated public variant is a static asset, not an API allowance.
  url.pathname === '/vendor/global-public.css' ||
  staticPage.has(url.pathname) || url.pathname.startsWith('/_next/static/') ||
  /^\/_next\/data\/[^/]+\/(?:index|checkout(?:\/status|\/success)?|auth|orders(?:\/request)?|shop|elsewhere\/arogya-yatra)\.json$/.test(url.pathname) ||
  /^\/(?:favicon\.ico|robots\.txt|manifest\.json|[^/]+\.(?:woff2?|png|svg|ico))$/.test(url.pathname)
);
