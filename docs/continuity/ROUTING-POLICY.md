# Current routing policy

Owner decision, 14 December 2026.

- Canonical website: https://wecare.digital/. Current public pages resolve normally.
- WWW: HTTP 302 to the apex Home, dropping path and query. Old subdomains (stack., ritual., hr. and every other name formerly caught by the *.wecare.digital wildcard) are removed from DNS and do not resolve. Existing explicit service hosts (mta-sts, sip, mail/DKIM and verification records) remain untouched.
- Missing apex public paths: shared HTTP 404 document, then Home in the browser, except the explicitly retired Elsewhere flight-planning predecessor and missing Shop detail URLs, which remain on the 404 document without automatic navigation (18 December owner requirement). No individual old-page redirect registry.
- Product catalogue rows with dedicated canonical product pages never generate a second Shop detail page. Only explicit canonical Shop destinations are exported; payment identities and the canonical destinations are unchanged.
- Keep the six existing Amplify rules and canonical /r/ short links. Active configured codes retain their destinations; unknown, inactive or expired codes go Home. No link records or customer/payment data are deleted.
- Do not publish the Git source revision as a website asset. Verify deployment through the successful Amplify job and matching private build evidence.
- All registered public pages (including Orders, GetKosh and UdyamBids) are indexable and listed in the public menu and sitemap. Orders content requires an authenticated customer session; private request, checkout, Vault, staff and error surfaces remain excluded. Public discovery uses the standard sitemap, robots policy and blog RSS only. Retired discovery files follow the generic missing-page response; no specific redirect rule.
- Complete current public pages and their backend contracts first; consolidate workspace afterward.

## Release sequence

1. Merge reviewed source, verify Amplify succeeds and the removed marker returns 404.
2. Apply the existing home-fallback CloudFormation template through its normal change-set review. No replacement of distribution, DNS, certificate or explicit service hosts.
3. Update the optional cloud QA stack from its committed template if in use. It receives matching private build evidence and retains its logs-only role.
4. Verify WWW Home forwarding and canonical short-link behavior with a small smoke check, not a historical URL crawl.

Keep historical audit records as evidence, not instructions to revive old routes.
