/**
 * Shared visual system for every authenticated /ws page and its Cognito login.
 * All selectors are rooted in .ws-shell.ws-notion or .wsauth-shell.ws-notion-auth.
 * No business logic, payment pricing, global public styles, or auth state changes.
 */
import React from 'react';

const WsNotionTheme: React.FC = () => (
  <style jsx global>{`

  /* Workspace document tokens must NOT leak into the shared public header, share dock or footer on the /ws login. */
  .ws-shell.ws-notion {
    --ws-canvas:#fbfbfa;
    --ws-paper:var(--color-bg);
    --ws-sidebar:var(--ws-paper);
    --ws-soft-panel:#fbfcf9;
    --ws-ink:var(--public-forest-ink);
    --ws-muted:var(--public-muted);
    --ws-hairline:#e8e8e5;
    --ws-hover:var(--public-hover-surface);
    --ws-green:var(--public-forest-ink);
    --ws-selected:var(--public-brand-lime);
    --bg:var(--ws-paper);
    --bg-secondary:var(--ws-soft-panel);
    --bg-hover:var(--ws-hover);
    --surface:var(--ws-paper);
    --text:var(--ws-ink);
    --text-muted:var(--ws-muted);
    --text-secondary:var(--ws-muted);
    --border:var(--ws-hairline);
    --border-light:#f0f0ed;
    --border-dark:#d7d7d2;
    --accent:var(--ws-green);
    --accent-hover:var(--ws-green);
    --shadow-sm:0 1px 2px rgba(35,35,35,.035);
    --shadow-md:0 2px 9px rgba(35,35,35,.045);
    --shadow-lg:0 4px 15px rgba(35,35,35,.06);
    --shadow-xl:0 12px 36px rgba(35,35,35,.07);
    --radius-lg:10px;
    --radius-xl:11px;
    --radius-2xl:12px;
    color:var(--ws-ink);
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
  }

  /* Signed-in navigation mirrors the homepage and /auth/ tokens.
     The full public BrandLockup renders its own transparent PNG and
     stacked wordmark. Do not paint a square or override its geometry. */
  /* /auth supplies the design reference: 2px lime sidebar separation is
     owned by WsShell's scoped layout CSS so it cannot lose a cascade race.
     This global theme owns only the white sidebar surface. */
  .ws-shell.ws-notion .ws-sidebar {
    background:var(--ws-paper,#fff);
  }
  /* The same Inter supporting-text scale and tracking used by /auth;
     navigation is not a second uncoordinated typography system. */
  .ws-shell.ws-notion .ws-nav-link {
    color:var(--public-brand-green,#1a1a1a);
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
    font-size:var(--public-menu-row-size);
    font-weight:600;
    line-height:1.35;
    letter-spacing:var(--public-body-tracking,-.125px);
    border-radius:13px;
  }
  .ws-shell.ws-notion .ws-nav-link:hover {
    background:var(--public-lime-tint,rgba(209,244,112,.22));
    color:var(--public-brand-green,#1a1a1a);
  }
  .ws-shell.ws-notion .ws-nav-link.active {
    background:var(--public-lime-tint,rgba(209,244,112,.22));
    color:var(--public-brand-green,#1a1a1a);
    font-weight:700;
  }
  .ws-shell.ws-notion .ws-nav-link.active .ws-nav-icon {
    color:var(--public-brand-green,#1a1a1a);
    background:var(--public-brand-lime,#d1f470);
  }
  .ws-shell.ws-notion .ws-main {
    background:var(--ws-paper);
  }
  /* On phones the bottom bar replaces the sidebar. Its 2px lime top edge
     is owned by WsShell layout CSS, not a competing global border rule. */
  .ws-shell.ws-notion .ws-bottomnav {
    background:var(--ws-paper);
  }
  .ws-shell.ws-notion .ws-bottom-link.active {
    color:var(--public-brand-green,#1a1a1a);
    background:var(--public-lime-tint,rgba(209,244,112,.22));
  }
  /* Windows high-contrast mode must use a system line instead of lime. */
  @media(forced-colors:active) {
    .ws-shell.ws-notion .ws-sidebar {
      border-inline-end-color:CanvasText;
    }
    .ws-shell.ws-notion .ws-bottomnav {
      border-top-color:CanvasText;
    }
  }
  .ws-shell.ws-notion .ws-content {
    width:100%;
    max-width:1250px;
    margin:0 auto;
    padding-top:24px;
  }
  @media(min-width:768px) {
    .ws-shell.ws-notion .ws-content {padding-top:40px}
  }

  /* Match the homepage Inter type ladder instead of using arbitrary
     compressed 740-weight display text and 11px micro-labels. */
  .ws-shell.ws-notion :is(
    .ws-home-title,.ib-title,.cl-title,.wsc-title,.wsx-title,.ws-page-title
  ) {
    color:var(--public-heading,var(--ws-ink));
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
    font-size:var(--public-workspace-title);
    font-weight:var(--public-card-weight,700);
    line-height:var(--public-card-leading,1.27);
    letter-spacing:var(--public-card-tracking,-.25px);
  }
  .ws-shell.ws-notion :is(
    .ws-home-eyebrow,.wsc-eyebrow,.wsx-eyebrow,.ws-page-eyebrow,.ib-eyebrow,.cl-eyebrow
  ) {
    box-sizing:border-box;
    width:fit-content;
    max-width:100%;
    overflow-wrap:anywhere;
    padding:var(--public-chip-padding);
    border-radius:var(--public-chip-radius);
    background:var(--public-accent-green-tint);
    color:var(--ws-ink);
    font-size:var(--public-meta-size,14px);
    letter-spacing:var(--public-body-tracking,-.125px);
    font-weight:600;
    text-transform:none;
  }
  .ws-shell.ws-notion :is(.ws-home-sub,.wsc-sub,.wsx-sub,.ws-page-note) {
    color:var(--public-muted,var(--ws-muted));
    font-size:var(--public-supporting-size,16px);
    line-height:1.45;
    letter-spacing:var(--public-body-tracking,-.125px);
  }

  /* Keep action labels and status colours independent from decorative accents. */
  .ws-shell.ws-notion .ws-home-card:focus-visible {
    outline:var(--public-focus-outline);
    outline-offset:var(--public-focus-gap);
  }
  .ws-shell.ws-notion .ws-home-grid {
    gap:10px;
  }
  .ws-shell.ws-notion .ws-home-card {
    background:var(--ws-paper);
    border-color:var(--ws-hairline);
    border-radius:var(--public-card-radius);
    box-shadow:none;
    min-height:92px;
  }
  .ws-shell.ws-notion .ws-home-card:hover {
    background:var(--public-search-field-surface);
    border-color:var(--public-control-boundary);
    box-shadow:var(--shadow-sm);
  }
  .ws-shell.ws-notion .ws-home-card-icon {
    background:#edf1eb;
    color:var(--ws-green);
    border-radius:8px;
  }

  /* Consistent hairline cards for Collect, Vault, Settings, Commerce and dialogs. */
  .ws-shell.ws-notion :is(
    .wsc-preview,.cc-card,.vc-card,.vl-card,.ws-settings-card,
    .ws-settings-push,.pc-table,.pc-detail
  ) {
    background:var(--ws-paper);
    border-color:var(--ws-hairline);
    border-radius:10px;
    box-shadow:none;
  }
  .ws-shell.ws-notion :is(.ib-row,.cl-row,.vc-file,.vl-file) {
    border-color:var(--ws-hairline);
    border-radius:8px;
    box-shadow:none;
  }
  .ws-shell.ws-notion :is(.ib-row.active,.cl-row.sel,.vc-file.sel,.vl-file.sel) {
    background:var(--ws-selected);
    border-color:#cbd8c8;
  }
  .ws-shell.ws-notion :is(.ib-avatar,.cl-avatar) {
    background:#e9eee8;
    color:var(--ws-green);
  }
  .ws-shell.ws-notion :is(.ib-search,.cl-search) {
    border-color:var(--ws-hairline);
    border-radius:8px;
  }
  .ws-shell.ws-notion :is(.wsc-tabs,.wsx-tabs,.vt-switch) {
    background:var(--ws-soft-panel);
    border-color:var(--ws-hairline);
    border-radius:9px;
  }
  .ws-shell.ws-notion :is(.wsc-tab.on,.vt-switch button.on) {
    background:var(--ws-paper);
    color:var(--ws-ink);
    border-radius:6px;
    box-shadow:var(--shadow-sm);
  }
  .ws-shell.ws-notion .wsx-tabs .wsx-tab.on {
    color:var(--ws-ink);
  }
  .ws-shell.ws-notion :is(.cc-btn,.vc-btn,.vl-btn,.cl-ghost,.ib-ghost,.ws-settings-signout) {
    border-radius:8px;
  }
  .ws-shell.ws-notion :is(
    .cc-field input,.vc-field input,.pc-toolbar input
  ) {
    border-radius:8px;
  }

  /* Keyboard and payment safety: do not override disabled/primary/destructive actions. */
  .ws-shell.ws-notion :is(a,button,input,textarea,select):focus-visible {
    outline:2px solid var(--ws-green);
    outline-offset:2px;
  }
  .ws-shell.ws-notion :is(input,textarea,select):not([type='checkbox']):not([type='radio']):focus-visible {
    border-color:var(--ws-green);
  }

  /* /ws login reproduces the supplied minimal form and reuses the exact
     homepage Header, PublicShare and Footer components. Everything below is
     scoped to the unauthenticated gate; the workspace pages remain unchanged. */
  .wsauth-shell.ws-notion-auth {
    --ws-login-lime:var(--public-brand-lime,#d1f470);
    --ws-login-lime-hover:var(--lime-hover,#c5e866);
    --ws-login-deep:var(--public-brand-green,#1a1a1a);
    --ws-login-ink:var(--public-body,#1a1a1a);
    --ws-login-field:var(--public-lime-tint,rgba(209,244,112,.22));
    --ws-login-muted:var(--public-muted,rgba(0,0,0,.54));
    width:100%;
    min-height:100vh;
    min-height:100dvh;
    background:#fff;
    color:var(--ws-login-ink);
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
  }
  .wsauth-shell.ws-notion-auth * {box-sizing:border-box}
  /* The homepage header is fixed: 108px desktop, 96px on phones. */
  .wsauth-shell.ws-notion-auth .wsauth-site {
    display:flex;
    flex-direction:column;
    min-height:100vh;
    min-height:100dvh;
    padding-top:108px;
    background:#fff;
  }
  .wsauth-shell.ws-notion-auth .wsauth-login-main {
    width:100%;
    background:#fff;
    flex:1;
    min-height:calc(100vh - 108px);
    min-height:calc(100dvh - 108px);
    display:flex;
    align-items:center;
    justify-content:center;
    padding:64px 24px 76px;
  }
  /* Borrow the customer /auth card's white, lime-top and lifted treatment,
     but retain the user's simpler /ws form, 13px corners, and Cognito/MFA. */
  .wsauth-shell.ws-notion-auth .wsauth-form {
    width:100%;
    max-width:520px;
    min-width:0;
    padding:clamp(26px,4vw,36px) clamp(22px,4.5vw,40px) clamp(28px,4.5vw,38px);
    background:var(--public-bg,#fff);
    border:1px solid var(--public-hairline,#e5e7eb);
    border-top:4px solid var(--ws-login-lime);
    border-radius:13px;
    box-shadow:0 14px 38px rgba(0,0,0,.08);
  }
  .wsauth-shell.ws-notion-auth .wsauth-public-share {
    width:100%;
    max-width:var(--public-content-max,1300px);
    min-width:0;
    margin-inline:auto;
    padding:0 var(--public-page-gutter,24px) 48px;
    overflow-x:hidden;
    overflow-x:clip;
  }
  [dir='rtl'] [data-amplify-theme='ws-homepage-lime-auth'] {
    direction:rtl;
    unicode-bidi:isolate;
  }

  /* Reuse the homepage BrandBadge component as-is: its BrandMark is a
     transparent inline SVG and its Inter 14px/600 type is the public badge
     contract. Only position the badge here: no second icon/pill CSS owner. */
  .wsauth-shell.ws-notion-auth .wsauth-eyebrow {
    display:flex;
    align-items:center;
    justify-content:flex-start;
    width:100%;
    margin:0 0 26px;
    font:inherit;
    color:inherit;
  }

  /* Remove the previous card/marketing treatment, not just its outline. */
  .wsauth-shell.ws-notion-auth [data-amplify-authenticator],
  .wsauth-shell.ws-notion-auth [data-amplify-authenticator] [data-amplify-container] {
    max-width:none;
    width:100%;
  }
  .wsauth-shell.ws-notion-auth [data-amplify-router] {
    width:100%;
    background:transparent;
    border:0;
    border-radius:0;
    padding:0;
    box-shadow:none;
    overflow:visible;
  }
  .wsauth-shell.ws-notion-auth [data-amplify-form] {padding:0}
  /* Typography uses Home's canonical Inter ladder, rather than Amplify
     defaults: 22px card heading, 16px supporting labels and 17px CTA. */
  .wsauth-shell.ws-notion-auth .amplify-heading {
    color:var(--public-heading,var(--ws-login-ink));
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
    font-size:var(--public-card-size,22px);
    font-weight:var(--public-card-weight,700);
    line-height:var(--public-card-leading,1.27);
    letter-spacing:var(--public-card-tracking,-.25px);
  }
  .wsauth-shell.ws-notion-auth .amplify-label {
    display:block;
    margin-bottom:9px;
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
    font-size:var(--public-supporting-size,16px);
    font-weight:600;
    letter-spacing:var(--public-body-tracking,-.125px);
    color:var(--public-body,var(--ws-login-ink));
  }
  /* Truly borderless homepage-lime-tint fields, including password visibility.
     The ring exists only on focus, to preserve keyboard accessibility. */
  .wsauth-shell.ws-notion-auth :is(.amplify-input,.amplify-select),
  .wsauth-shell.ws-notion-auth .amplify-passwordfield .amplify-input {
    width:100%;
    min-height:56px;
    border:0!important;
    border-radius:13px!important;
    background:var(--ws-login-field)!important;
    box-shadow:none!important;
    color:var(--ws-login-ink)!important;
    font-family:var(--font-sans,Inter,system-ui,sans-serif)!important;
    font-size:var(--public-supporting-size,16px)!important;
    font-weight:var(--public-body-weight,400);
    letter-spacing:var(--public-body-tracking,-.125px);
    padding-inline:17px;
  }
  .wsauth-shell.ws-notion-auth :is(.amplify-input,.amplify-select)::placeholder {
    color:var(--public-muted,rgba(0,0,0,.54));
    opacity:1;
  }
  /* Chrome/Android autofill must not recolor the lime-tint field yellow.
     Browser autofill needs an OPAQUE inset color to cover its native yellow.
     #f5fde0 is exactly the #d1f470 public tint at 22% over the white canvas,
     not a new brand color. The inset fill is not a border or focus ring. */
  .wsauth-shell.ws-notion-auth .amplify-input:-webkit-autofill {
    -webkit-text-fill-color:var(--ws-login-ink)!important;
    -webkit-box-shadow:0 0 0 1000px #f5fde0 inset!important;
  }
  .wsauth-shell.ws-notion-auth .amplify-field-group__control {
    background:var(--ws-login-field);
    border:0!important;
    border-radius:13px;
    box-shadow:none!important;
  }
  /* No hover border, border-color or shadow on username, password or the eye.
     Preserve focus outlines for keyboard input and validation errors. */
  .wsauth-shell.ws-notion-auth :is(.amplify-input,.amplify-select):hover,
  .wsauth-shell.ws-notion-auth .amplify-field-group__control:hover,
  .wsauth-shell.ws-notion-auth .amplify-passwordfield:hover .amplify-field-group__control,
  .wsauth-shell.ws-notion-auth .amplify-field-group__outer-end .amplify-button:hover:not(:disabled) {
    border:0!important;
    border-color:transparent!important;
    box-shadow:none!important;
    background:var(--ws-login-field)!important;
  }
  /* /auth uses a single underline rather than a heavy full-outline field.
     Keep a visible 2px focus indicator, but never the thick green box ring
     users saw when clicking into username/password. */
  .wsauth-shell.ws-notion-auth :is(.amplify-input,.amplify-select):focus {
    border:0!important;
    outline:0!important;
    box-shadow:inset 0 -2px 0 var(--ws-login-deep)!important;
  }
  .wsauth-shell.ws-notion-auth .amplify-passwordfield .amplify-input:focus {
    /* Preserve the input-level underline as fallback if a browser fails
       to paint the wrapper's :focus-within treatment. */
    outline:0!important;
  }
  .wsauth-shell.ws-notion-auth .amplify-passwordfield .amplify-field-group__control:focus-within {
    outline:0;
    box-shadow:inset 0 -2px 0 var(--ws-login-deep)!important;
  }
  /* Retain the palette on Chrome autofilled username/password during focus. */
  .wsauth-shell.ws-notion-auth .amplify-input:-webkit-autofill:focus {
    -webkit-box-shadow:inset 0 -2px 0 var(--ws-login-deep),0 0 0 1000px #f5fde0 inset!important;
  }
  .wsauth-shell.ws-notion-auth .amplify-field-group__outer-end .amplify-button {
    display:inline-flex;
    align-items:center;
    justify-content:center;
    min-width:48px;
    min-height:56px;
    border:0!important;
    border-radius:0 13px 13px 0;
    color:var(--ws-login-ink);
    background:var(--ws-login-field);
  }
  .wsauth-shell.ws-notion-auth :is(.amplify-input,.amplify-select)[aria-invalid='true'] {
    outline:2px solid #1f2937!important;
    outline-offset:2px!important;
  }
  .wsauth-shell.ws-notion-auth .amplify-field__error-message {
    color:#1f2937;
    font-size:13px;
  }

  /* Match the public /auth action language: tinted rest, underlined Inter text,
     bright lime hover, subtle lift, accessible focus and disabled feedback.
     Keep Option C's 200x46 right-aligned sign-in layout and 13px corners. */
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='primary'] {
    gap:10px;
    width:100%;
    min-height:52px;
    display:flex;
    align-items:center;
    justify-content:center;
    padding:10px 18px;
    border:0!important;
    border-radius:13px;
    background-color:var(--public-lime-tint,var(--ws-login-field));
    color:var(--public-brand-green,var(--ws-login-deep));
    box-shadow:none;
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
    font-size:var(--public-cta-font-size,17px);
    font-weight:700;
    line-height:1.35;
    text-align:center;
    text-decoration:underline;
    text-decoration-thickness:1.5px;
    text-underline-offset:4px;
    cursor:pointer;
    touch-action:manipulation;
    -webkit-tap-highlight-color:transparent;
    transition:background-color .18s ease,transform .18s ease,box-shadow .18s ease,text-decoration-color .18s ease;
  }
  .wsauth-shell.ws-notion-auth[data-wsauth-signin='true'] .amplify-button[data-variation='primary'] {
    width:200px;
    max-width:100%;
    min-height:46px;
    margin-inline-start:auto;
    margin-inline-end:0;
    align-self:flex-end;
    border-radius:13px;
  }
  /* Material Symbols Rounded is loaded as a small subset; login glyph only
     belongs to the actual Sign in route, not MFA Verify or Reset password. */
  .wsauth-shell.ws-notion-auth[data-wsauth-signin='true'] .amplify-button[data-variation='primary']::before {
    content:'login';
    display:inline-block;
    font-family:'Material Symbols Rounded';
    font-size:23px;
    line-height:1;
    font-weight:400;
    font-style:normal;
    white-space:nowrap;
    letter-spacing:normal;
    text-transform:none;
    font-feature-settings:'liga';
    -webkit-font-feature-settings:'liga';
    font-variation-settings:'FILL' 0,'wght' 400,'GRAD' 0,'opsz' 24;
  }
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='primary']:hover:not(:disabled) {
    background-color:var(--public-brand-lime,var(--ws-login-lime));
    transform:translateY(-1px);
    box-shadow:var(--public-lift-shadow,0 4px 12px rgba(0,0,0,.12))!important;
    text-decoration-color:transparent;
  }
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='primary']:focus-visible {
    outline:3px solid var(--public-brand-green,var(--ws-login-deep));
    outline-offset:3px;
  }
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='primary']:active:not(:disabled) {
    background-color:var(--public-brand-lime,var(--ws-login-lime));
    transform:none;
    box-shadow:none!important;
  }
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='primary']:disabled {
    opacity:.6;
    cursor:not-allowed;
    transform:none;
    box-shadow:none!important;
  }
  /* Recovery links use the same /auth action fill, underline and hover-lift,
     but retain 14px secondary text and a 44px touch target. */
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='link'] {
    display:inline-flex;
    align-items:center;
    justify-content:center;
    width:max-content;
    max-width:100%;
    margin-inline:auto;
    min-height:44px;
    padding:10px 18px;
    border:0!important;
    border-radius:13px;
    background:var(--public-lime-tint,var(--ws-login-field));
    color:var(--public-brand-green,var(--ws-login-deep));
    font-family:var(--font-sans,Inter,system-ui,sans-serif);
    font-size:var(--public-meta-size,14px);
    font-weight:700;
    line-height:1.35;
    text-align:center;
    text-decoration:underline;
    text-decoration-thickness:1.5px;
    text-underline-offset:4px;
    cursor:pointer;
    touch-action:manipulation;
    -webkit-tap-highlight-color:transparent;
    transition:background-color .18s ease,transform .18s ease,box-shadow .18s ease,text-decoration-color .18s ease;
  }
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='link']:hover:not(:disabled) {
    background:var(--public-brand-lime,var(--ws-login-lime));
    transform:translateY(-1px);
    box-shadow:var(--public-lift-shadow,0 4px 12px rgba(0,0,0,.12));
    text-decoration-color:transparent;
  }
  .wsauth-shell.ws-notion-auth .amplify-button[data-variation='link']:disabled {
    opacity:.6;
    cursor:not-allowed;
    transform:none;
    box-shadow:none;
  }
  .wsauth-shell.ws-notion-auth [data-amplify-authenticator] :is(a,button):focus-visible {
    outline:3px solid var(--public-brand-green,var(--ws-login-deep));
    outline-offset:3px;
  }

  /* MFA/radio choices must remain interactive in the same borderless form. */
  .wsauth-shell.ws-notion-auth [data-amplify-authenticator-select-mfa-type] .amplify-radio {
    min-height:50px;
    display:flex;
    align-items:center;
    gap:12px;
    padding:12px 14px;
    border:0;
    border-radius:12px;
    background:var(--ws-login-field);
  }
  .wsauth-shell.ws-notion-auth [data-amplify-authenticator-select-mfa-type] .amplify-radio:focus-within {
    outline:2px solid var(--ws-login-deep);
    outline-offset:2px;
  }
  .wsauth-shell.ws-notion-auth [data-amplify-authenticator-select-mfa-type] .amplify-radio__button {
    --amplify-components-radio-button-color:var(--ws-login-deep);
    --amplify-components-radio-button-border-color:#74786f;
  }
  @media(max-width:767px) {
    .wsauth-shell.ws-notion-auth .wsauth-site {padding-top:96px}
    .wsauth-shell.ws-notion-auth .wsauth-form {padding:28px 20px 30px;border-radius:13px}
    .wsauth-shell.ws-notion-auth .wsauth-login-main {
      min-height:calc(100vh - 96px);
      min-height:calc(100dvh - 96px);
      padding:38px 18px 54px;
    }
    .wsauth-shell.ws-notion-auth .wsauth-public-share {
      padding-inline:16px;
      padding-bottom:40px;
    }
  }
  @media(prefers-reduced-motion:reduce) {
    .ws-shell.ws-notion .ws-home-card {transition:none}
    .wsauth-shell.ws-notion-auth .amplify-button[data-variation='primary'] {transition:none}
    .wsauth-shell.ws-notion-auth .amplify-button[data-variation='link'] {transition:none}
    .wsauth-shell.ws-notion-auth :is(.amplify-button[data-variation='primary'],.amplify-button[data-variation='link']):hover:not(:disabled) {transform:none}
  }
  @media(forced-colors:active) {
    .ws-shell.ws-notion .ws-nav-link.active,
    .ws-shell.ws-notion .ws-bottom-link.active {border:1px solid Highlight}
    .wsauth-shell.ws-notion-auth :is(.amplify-input,.amplify-select) {outline:1px solid CanvasText!important}
    .wsauth-shell.ws-notion-auth .wsauth-eyebrow {border:1px solid CanvasText}
    .wsauth-shell.ws-notion-auth .amplify-button[data-variation='primary'] {border:2px solid ButtonText!important}
  }

  /* Equivalent /ws page roles, not the compact six-destination bottom bar. */
  @media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
    .ws-shell.ws-notion :is(.ws-home-title,.ib-title,.cl-title,.wsc-title,.wsx-title,.ws-page-title){
      font-size:var(--public-enlarged-hero-size);line-height:1.1;overflow-wrap:anywhere;
    }
    .ws-shell.ws-notion :is(.ws-home-sub,.wsc-sub,.wsx-sub,.ws-page-note){
      font-size:var(--public-enlarged-body-size);overflow-wrap:anywhere;
    }
    .ws-shell.ws-notion :is(.wsc-tab,.wsx-tab,.vt-switch button){font-size:var(--public-menu-row-size)}
    .ws-shell.ws-notion :is(.ib-search,.cl-search) input,
    .wsauth-shell.ws-notion-auth :is(.amplify-input,.amplify-select),
    .wsauth-shell.ws-notion-auth .amplify-passwordfield .amplify-input{font-size:var(--public-enlarged-form-size)!important}
  }

  /* ui/Modal dialogs sit above the mobile bottom nav (1100) and the support widget (1300),
     as .workspace-shell does for /workspace. !important beats Modal's inline z-index. */
  .ws-shell.ws-notion .ui-modal-overlay {z-index:1400!important}

  `}</style>
);

export default WsNotionTheme;
