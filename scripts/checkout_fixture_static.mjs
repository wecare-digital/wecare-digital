const staticPage = new Set(['/','/shop/','/checkout/','/checkout/status/','/checkout/success/','/auth','/auth/','/orders/','/orders/request/','/elsewhere/arogya-yatra/','/elsewhere/trip/','/elsewhere/visa/','/shop/merchandise/','/relay-os/']);
export const isPublicStyleAsset = path => /^\/vendor\/global-public(?:\.[a-f0-9]{64})?\.css$/.test(path)
  || ['/fonts/inter-4.1.css','/fonts/InterVariable-4.1.woff2','/fonts/InterVariable-4.1-public-latin-55f4af088839cc94.woff2'].includes(path);
export const allowedCheckoutStatic = (url, origin) => url.origin===origin.origin && (
  // The generated public variant is a static asset, not an API allowance.
  isPublicStyleAsset(url.pathname) ||
  staticPage.has(url.pathname) || url.pathname.startsWith('/_next/static/') ||
  /^\/_next\/data\/[^/]+\/(?:index|checkout(?:\/status|\/success)?|auth|orders(?:\/request)?|shop(?:\/merchandise)?|elsewhere\/(?:arogya-yatra|trip|visa)|relay-os)\.json$/.test(url.pathname) ||
  /^\/(?:favicon\.ico|robots\.txt|manifest\.json|[^/]+\.(?:woff2?|png|svg|ico))$/.test(url.pathname)
);
