import React from 'react';

const S: React.CSSProperties = { fontSize: 14, fontWeight: 700, marginBottom: 8, color: 'var(--public-text,#1a1a1a)' };
const pre: React.CSSProperties = { background: 'var(--bg-hover)', color: 'var(--text)', padding: 12, borderRadius: 8, fontSize: 10, lineHeight: 1.6, whiteSpace: 'pre-wrap', margin: 0, maxHeight: 280, overflowY: 'auto' };

function Card ( { title, children }: { title: string; children: React.ReactNode } ) {
  return <div className="card" style={ { padding: 20, marginBottom: 16 } }><h3 style={ S }>{ title }</h3>{ children }</div>;
}

function JCard ( { n, title, desc, code }: { n: string; title: string; desc: string; code: string } ) {
  return (
    <div className="card" style={ { padding: 16, marginBottom: 12 } }>
      <div style={ { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 } }>
        <span style={ { padding: '2px 8px', background: '#d1f470', color: 'var(--public-text,#1a1a1a)', borderRadius: 6, fontSize: 11, fontWeight: 700 } }>#{ n }</span>
        <span style={ { fontSize: 13, fontWeight: 600, color: '#1a1a1a' } }>{ title }</span>
      </div>
      <div style={ { fontSize: 11, color: '#6b7280', marginBottom: 8 } }>{ desc }</div>
      <pre style={ pre }>{ code }</pre>
    </div>
  );
}

export default function InstructionsContent () {
  return (
    <div style={ { maxWidth: 960 } }>
      <h2 style={ { fontSize: 18, fontWeight: 700, marginBottom: 16 } }>SEO Autopilot — Instructions & Standards</h2>

      <Card title="Overview">
        <p style={ { fontSize: 13, color: '#374151', lineHeight: 1.7, margin: 0 } }>
          SEO for wecare.digital. SEO values are written by people and derived by deterministic templates; no AI model generates SEO.
          AWS-native blog posts plus public site, product, and system pages.
          Every page gets clean JSON-LD (no duplicates) and meta tags.
          Existing audit records can still be reviewed and cleaned. Human approval required.
        </p>
      </Card>

      {/* Current schema examples contain placeholders rather than historical page copy. */ }
      <JCard n="1" title="Published blog article — BlogPosting and BreadcrumbList"
        desc="Derive article fields from the current published AWS record. Attach FAQPage only when an approved record exists."
        code={ `// Article example: replace placeholders from the current post
{
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  "headline": "{ARTICLE_TITLE}",
  "description": "{CURRENT_DESCRIPTION}",
  "url": "{CANONICAL_POST_URL}",
  "datePublished": "{PUBLISHED_AT}",
  "dateModified": "{UPDATED_AT}",
  "author": { "@type": "Person", "name": "{AUTHOR_NAME}" },
  "publisher": { "@id": "https://wecare.digital/#organization" },
  "inLanguage": "en-IN"
}
// BreadcrumbList: Home → Blog → current article.
// FAQPage: approved FAQ records only.` } />

      <JCard n="2" title="Registered public page — WebPage and site entities"
        desc="Use config/public-pages.json and the current page metadata as the authority. Never advertise a missing route."
        code={ `{
  "@context": "https://schema.org",
  "@type": "WebPage",
  "name": "{CURRENT_PAGE_TITLE}",
  "description": "{CURRENT_PAGE_DESCRIPTION}",
  "url": "{CANONICAL_PAGE_URL}",
  "isPartOf": { "@id": "https://wecare.digital/#website" },
  "inLanguage": "en-IN"
}
// Use the current Organization and WebSite nodes; add only supported page schema.` } />

      <JCard n="3" title="Shop detail — ItemPage"
        desc="The current image-free shop emits ItemPage. Do not add a Product, Offer, or product image that the page does not provide."
        code={ `{
  "@context": "https://schema.org",
  "@type": "ItemPage",
  "@id": "{CURRENT_SHOP_ROUTE}#webpage",
  "url": "{CANONICAL_PRODUCT_URL}",
  "name": "{CURRENT_PRODUCT_NAME}",
  "description": "{CURRENT_DESCRIPTION}",
  "isPartOf": { "@id": "https://wecare.digital/#website" },
  "publisher": { "@id": "https://wecare.digital/#organization" },
  "inLanguage": "en-IN"
}` } />

      <JCard n="4" title="System pages — no public marketing schema"
        desc="Authentication, checkout and payment status are functional pages. Missing paths use the shared 404 document."
        code={ `// Checkout and payment status: retain noindex.
// Authenticated workspace: retain noindex and authorization.
// Missing public page: HTTP 404 and Home handoff.` } />

      {/* ═══ 5. NEW PAGE ═══ */ }
      <JCard n="5" title='Any New Page (future)'
        desc="New blog/page/product created → the deterministic engine applies the correct schema set."
        code={ `// New blog post is saved in the SEO Tools DynamoDB table
// Deterministic engine derives BlogPosting + BreadcrumbList from the post
// FAQPage only from an approved stored record

// New site page / shop detail → use the current route and page schema contract

// System page → minimal WebPage or null (noindex)`} />

      {/* Rules */ }
      <Card title="Rules">
        <ul style={ { fontSize: 13, color: '#374151', lineHeight: 2, margin: 0, paddingLeft: 20 } }>
          <li>Clean = wipe stored audit records for a page</li>
          <li>Blog titles: expert-written only</li>
          <li>Stored audit records require human approval before they are used</li>
          <li>Maintain only relevant keywords on current published articles; do not import historical brand keyword lists</li>
          <li>All old duplicate JSON-LD wiped on Apply — complete replacement</li>
          <li>Author is stored per AWS post; the current Admin identity is the default</li>
        </ul>
      </Card>

      {/* Architecture */ }
      <Card title="Architecture">
        <pre style={ { ...pre, lineHeight: 1.8 } }>{ `Dashboard → authenticated wecare.digital/api/seo-tools/*
         → SEO Lambda → AWS-native BlogPost records in SeoToolsTable
         → retained DynamoDB audit + log records (PITR)
         → conditional approval → SEO saved to the AWS BlogPost
         → public read API → Amplify static /blog and /post/{slug}

Keywords: current article metadata only; no historical keyword registry
JSON-LD: BlogPosting + BreadcrumbList; FAQPage only with approved content
Mutations: fail-closed idempotency claims; actor always comes from Cognito
Pages/products: review only; apply is intentionally unsupported`}</pre>
      </Card>
    </div>
  );
}
