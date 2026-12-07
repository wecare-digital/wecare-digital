// Standalone callback for Playwright addInitScript; no imported closure or real session.
export function initFocusedSessionHint(layoutQA) {
  const key = 'wecare.customer.sessionHint';
  // The layout case visits Home, then signed-out Auth, then synthetic signed-in
  // Checkout and Orders in one context. Skipping a write on Auth alone leaves
  // the Home hint in same-origin localStorage and triggers profile review.
  if (layoutQA && (location.pathname === '/' || /^\/auth\/?$/.test(location.pathname))) {
    localStorage.removeItem(key);
    return;
  }
  localStorage.setItem(key, JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false}));
}
