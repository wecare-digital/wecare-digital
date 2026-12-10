# Acceptance checklist (run per release that touches shared design)

Visual (desktop, mobile 375, narrow 320, tablet 768/1024, foldable, RTL):
- [ ] Primary, secondary, quiet, danger actions; sm/md/lg sizes; disabled; busy; done/failed status
- [ ] Icon buttons: default, quiet, danger, busy
- [ ] Forms and search controls keep focus ring and validation text

Accessibility:
- [ ] Keyboard-only walk of Header, Orders, Checkout; Alt+Shift+M reaches main
- [ ] Status labels announced (polite for done, assertive for failed)

SEO (public, no sign-in):
- [ ] Fresh rendered crawl of Home, Shop, Relay OS, Blog, Terms, Privacy
- [ ] robots.txt and sitemap.xml fetch 200
- [ ] Search Console coverage and Core Web Vitals compared with previous release

Operations:
- [ ] Amplify job succeeds on first attempt or exactly one auto-retry occurs per commit

## Last run (head bc0bc4349)

Automated only: 83 of 83 Chromium scenarios, content and SEO static checks, legal and action contracts. Not run: device, foldable, screen-reader, Search Console, Amplify checks. See [cleanup verification](../../../audit/2026-12-cleanup-verification.md).
