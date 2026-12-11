import React from 'react';

/** Shared MatterCount screen and print rules. Mounted only by calculator tools.
 * Report-specific palette and print behavior remain independent of field paint.
 */
export default function GreenLedgerStyles() {
  return <style jsx global>{`
        .gl-page{
          --gl-forest:var(--public-brand-green);
          --gl-lime:var(--public-brand-lime);
          --gl-ink:var(--public-body);
          --gl-muted:var(--public-muted);
          --gl-border:var(--public-muted);
          --gl-surface:var(--public-bg);
          --gl-tint:var(--public-lime-tint);
          --gl-hairline:var(--public-hairline);
          /* form-controls.css sets select min-height from this variable with !important, so raise it here to reach 44px touch targets. */
          --control-h:44px;
        }
        .gl-page .gl-wrap{box-sizing:border-box;max-width:var(--public-content-max);margin:0 auto;padding:calc(var(--public-hero-section-gap) - var(--public-page-bottom)) var(--public-responsive-gutter) var(--public-page-bottom);padding-left:var(--public-safe-gutter-left);padding-right:var(--public-safe-gutter-right);color:var(--public-body);font-size:var(--public-body-size);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);min-width:0}
        .gl-page .gl-wrap *{box-sizing:border-box;min-width:0}
        .gl-page .gl-wrap h2{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);margin:0 0 var(--space-3);color:var(--public-heading);letter-spacing:var(--public-section-tracking);overflow-wrap:anywhere}
        .gl-page .gl-wrap h3{font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);margin:28px 0 8px;color:var(--public-heading);overflow-wrap:anywhere}
        .gl-page .gl-wrap h4{font-size:var(--public-supporting-size);margin:16px 0 6px;color:var(--gl-forest)}
        .gl-page .gl-wrap p,.gl-page .gl-wrap li{overflow-wrap:anywhere}
        .gl-page .gl-wrap a{color:var(--gl-forest);text-decoration:underline;text-underline-offset:3px}
        .gl-page .gl-list{padding-left:22px;margin:12px 0}
        .gl-page .gl-intro{background:transparent;border:0;border-radius:0;padding:0}
        .gl-page .gl-intro,.gl-page .gl-form{margin-bottom:var(--space-6)}
        .gl-page .gl-hint{color:var(--gl-muted);font-size:var(--public-supporting-size);margin:6px 0 0}
        .gl-page .gl-fieldset{min-inline-size:0;border:0;border-block-start:1px solid var(--public-card-hairline);border-radius:0;margin:var(--space-6) 0;padding:var(--space-4) 0}
        .gl-page .gl-fieldset legend{font-weight:700;color:var(--public-brand-green);padding:0 var(--space-2) 0 0;font-size:var(--public-card-size)}
        .gl-page .gl-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
        @media(min-width:760px){.gl-page .gl-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 24px}}
        .gl-page .gl-field{display:flex;flex-direction:column;gap:var(--space-2)}
        .gl-page .gl-label{font-size:var(--public-supporting-size);font-weight:600;color:var(--public-text);display:block}
        .gl-page .gl-unit{font-weight:400;color:var(--gl-muted)}
        .gl-page .gl-input{width:100%;max-width:100%;min-width:0}
        .gl-page .gl-file{width:100%;max-width:100%;min-height:44px}
        /* Shared public-form-field owns invalid and focus paint; inline errors retain their ARIA association. */
        .gl-page .gl-error-text{margin:0;padding:var(--space-2);color:var(--public-status-neutral-ink);background:var(--public-status-neutral-surface);border-radius:var(--public-control-radius);font-size:var(--public-supporting-size);font-weight:500}
        .gl-page .gl-check-row{display:flex;gap:12px;align-items:flex-start;min-height:44px}
        .gl-page .gl-checkbox{margin:10px 0 0;flex:none}
        .gl-page .gl-help{font-size:var(--public-supporting-size);color:var(--gl-muted)}
        .gl-page .gl-help summary{width:max-content;max-width:100%;min-height:44px}
        .gl-page .gl-help p{margin:0 0 8px;padding:10px 12px;background:var(--gl-tint);border-radius:8px;color:var(--gl-ink)}
        .gl-page .gl-btn{min-width:44px;max-width:100%} /* Shared non-Home Submit Request action theme. */
        .gl-page .gl-actions{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}
        .gl-page .gl-wrap :focus-visible:not([data-public-form-field]){outline:3px solid var(--gl-forest);outline-offset:3px;box-shadow:none}
        .gl-page .gl-error-summary{border:1px solid var(--public-card-hairline);border-inline-start:3px solid var(--danger);border-radius:var(--public-card-radius);padding:12px 16px;margin:16px 0;background:var(--public-status-neutral-surface);color:var(--public-status-neutral-ink)}
        .gl-page .gl-error-summary h3{margin-top:0}
        .gl-page .gl-notice{border:2px solid var(--gl-forest);border-radius:10px;padding:10px 14px;margin-top:14px;background:var(--gl-tint)}
        .gl-page .gl-notice.is-error{border-inline-start:3px solid var(--danger);background:var(--public-status-neutral-surface);color:var(--public-status-neutral-ink)}
        .gl-page .gl-notice p{margin:4px 0}
        .gl-page .gl-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .gl-page .gl-report{position:relative;background:var(--gl-surface);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);padding:var(--public-card-padding);overflow:hidden}
        .gl-page .gl-report-head h2{margin-top:0}
        .gl-page .gl-meta{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin:12px 0}
        @media(min-width:760px){.gl-page .gl-meta{grid-template-columns:repeat(2,minmax(0,1fr))}}
        .gl-page .gl-meta dt{font-weight:600;color:var(--gl-muted);font-size:15px}
        .gl-page .gl-meta dd{margin:0;overflow-wrap:anywhere}
        .gl-page .gl-hash{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:14px;word-break:break-all}
        .gl-page .gl-banner{border:2px dashed var(--gl-forest);padding:8px 12px;border-radius:8px;background:var(--gl-tint)}
        .gl-page .gl-headline{font-size:clamp(19px,2.4vw,24px);font-weight:700;color:var(--gl-forest);background:var(--gl-lime);padding:12px 14px;border-radius:10px}
        .gl-page .gl-table-wrap{width:100%;max-width:100%;overflow-x:auto;margin:10px 0;border:1px solid var(--gl-hairline);border-radius:8px}
        /* Tables with four or more columns keep a readable width and scroll inside their focusable region
           on narrow screens, instead of squeezing cells until words break letter by letter. */
        .gl-page .gl-table.gl-table-wide td,.gl-page .gl-table.gl-table-wide th{overflow-wrap:normal;word-break:normal;min-width:7.5rem}
        .gl-page .gl-table.gl-cols-4{min-width:36rem!important}.gl-page .gl-table.gl-cols-5{min-width:44rem!important}.gl-page .gl-table.gl-cols-6,.gl-page .gl-table.gl-cols-7,.gl-page .gl-table.gl-cols-8{min-width:52rem!important}
        .gl-page .gl-table{border-collapse:collapse;width:100%;font-size:16px}
        /* Global CSS sets white-space:nowrap on cells; cells here must wrap so tables reflow at 320px. */
        .gl-page .gl-table th,.gl-page .gl-table td{text-align:start;vertical-align:top;padding:var(--public-table-cell-block) var(--public-table-cell-inline);border-bottom:1px solid var(--gl-hairline);overflow-wrap:anywhere;white-space:normal}
        .gl-page .gl-table tbody th{font-weight:600;width:42%}
        .gl-page .gl-table thead th{background:var(--gl-forest);color:var(--gl-lime)}
        .gl-page .gl-unknown{font-weight:700;color:var(--gl-ink);border-bottom:2px dashed var(--gl-ink)}
        .gl-page .gl-notachieved{font-weight:700;color:var(--gl-forest);border-bottom:2px dotted var(--gl-forest)}
        .gl-page .gl-steps{padding-left:22px}
        .gl-page .gl-steps li{margin:6px 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:14px}
        .gl-page .gl-warnings{padding-left:20px;font-weight:600}
        .gl-page .gl-watermark{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:clamp(48px,14vw,150px);font-weight:800;color:rgba(26,58,42,.12);pointer-events:none;letter-spacing:.1em;z-index:0}
        .gl-page [data-gl-tool="energy"] .gl-report>*{position:relative;z-index:1}
        .gl-page .gl-print-only{display:none}
        @media(max-width:767px){
          .gl-page .gl-wrap{padding-block:calc(var(--public-hero-section-gap) - var(--public-page-bottom)) var(--public-page-bottom)}
          .gl-page .gl-wrap h2{font-size:var(--public-mobile-section-size)}
          .gl-page .gl-wrap h3{font-size:var(--public-mobile-card-size)}
          .gl-page .gl-report{padding:var(--public-card-padding-mobile)}
        }
        @media(max-width:480px){.gl-page .gl-actions .gl-btn{flex:1 1 100%}}
        @media(prefers-reduced-motion:reduce){.gl-page *,.gl-page *::before,.gl-page *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
        @media(forced-colors:active){
          .gl-page .gl-btn,.gl-page .gl-input{border-color:ButtonText}
          .gl-page .gl-headline{border:2px solid CanvasText}
        }
        @media print{
          header,footer,nav,.rh-shell,.rh-hero,.gl-no-print,.gl-intro,.gl-form,.gl-actions{display:none!important}
          body *{box-shadow:none!important}
          .gl-page .gl-report{border:0;padding:0;overflow:visible}
          .gl-page .gl-wrap{padding:0;max-width:none;font-size:11pt}
          .gl-page .gl-table-wrap{overflow:visible;border:0}
          .gl-page .gl-table.gl-table-wide{min-width:0!important}
          .gl-page .gl-report section{break-inside:avoid-page}
          .gl-page .gl-watermark{position:fixed;color:rgba(0,0,0,.18)}
          .gl-page .gl-print-only{display:block}
          .gl-page .gl-headline{background:none;border:2px solid #000;color:#000}
          .gl-page .gl-table thead th{background:none;color:#000;border-bottom:2px solid #000}
        }
      `}</style>;
}
