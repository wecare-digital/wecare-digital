import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { inspectPostTypography } from './public_article_typography.mjs';

// No remote page, provider or customer records: just independent CSS role values.
const fixture = `<!doctype html><style>
  :root { --font-sans: Inter, sans-serif; --public-body-size:20px;
    --public-body-weight:400; --public-body-leading:1.4; --public-body-tracking:-.125px;
    --public-section-size:26px; --public-section-weight:700; --public-section-leading:1.08;
    --public-section-tracking:-1.2px; --public-feature-heading-size:22px;
    --public-card-weight:700; --public-card-leading:1.27; --public-card-tracking:-.25px;
    --public-meta-size:14px; --public-body:#1a3a2a; --public-heading:#1a3a2a;
    --public-text:#1a3a2a; --public-muted:#59665b; }
  @media (min-width:280px) and (max-width:767px) { :root { --public-body-size:22px; } }
  * { box-sizing:border-box; }
  body { margin:0; font-family:var(--font-sans); }
  .rh-hero, article { width:100%; max-width:700px; margin:auto; }
  p,h2,h3 { margin:0; }
  p { font-size:var(--public-body-size); font-weight:var(--public-body-weight); line-height:var(--public-body-leading); letter-spacing:var(--public-body-tracking); color:var(--public-body); }
  h2 { font-size:var(--public-section-size); font-weight:var(--public-section-weight); line-height:var(--public-section-leading); letter-spacing:var(--public-section-tracking); color:var(--public-heading); }
  h3 { font-size:var(--public-feature-heading-size); font-weight:var(--public-card-weight); line-height:var(--public-card-leading); letter-spacing:var(--public-card-tracking); color:var(--public-heading); }
  .byline { font-size:var(--public-meta-size); font-weight:600; line-height:var(--public-body-leading); letter-spacing:var(--public-body-tracking); color:var(--public-text); }
  .rss-icon { display:inline-block; width:44px; height:44px; border-radius:50%; }
</style><div class="rh-hero">Example</div><article class="article-shell" data-public-post-type="home">
  <h2 class="post-title">Title</h2><div class="byline"><b class="byline-mark">QA</b></div>
  <div class="content"><p>Body text</p><h2>Section</h2><h3>Feature</h3></div>
  <h2 class="post-related-title">Continue reading</h2><a class="rss-icon" href="/blog/rss.xml">RSS</a>
</article>`;

test('independent typography probes preserve exact role checks at stress and normal widths', async () => {
  const browser = await chromium.launch({headless:true, ...(process.env.QA_CHROMIUM_EXECUTABLE ? {executablePath:process.env.QA_CHROMIUM_EXECUTABLE} : {})});
  try {
    for (const width of [160,280,390,1440]) {
      const context = await browser.newContext({viewport:{width,height:640},serviceWorkers:'block'});
      try {
        await context.route('**/*',route=>route.abort());
        const page = await context.newPage();
        await page.setContent(fixture);
        const before = await page.locator('article *').count();
        const result = await page.evaluate(inspectPostTypography);
        assert.deepEqual(result.issues,[],`${width}: ${JSON.stringify(result)}`);
        assert.deepEqual(Object.values(result.measured).map(role=>role.size),[width===280||width===390?22:20,26,22,14]);
        assert.equal(await page.locator('article *').count(),before,'No measurement nodes retained');
        await page.locator('.content h2').evaluate(node=>node.style.fontSize='19px');
        const invalid = await page.evaluate(inspectPostTypography);
        assert.equal(invalid.issues.length,1);
        assert.match(invalid.issues[0],/Home type role mismatch: .*19px/);
        assert.equal(await page.locator('article *').count(),before);
        console.log(`Typography ${width}px: exact roles, negative heading control and cleanup passed`);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});
