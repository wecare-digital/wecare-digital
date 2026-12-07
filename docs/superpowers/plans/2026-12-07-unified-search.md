# Unified lime search implementation plan

**Goal:** Apply the approved 10px, pale-lime idle and white/brand-lime active search design to public and workspace search without new infrastructure.

**Architecture:** Reuse search-specific tokens and explicit search selectors; preserve result providers, form semantics, focus, permissions, debounce, and voice lifecycle. Keep unrelated dropdown panels, other form fields and buttons unchanged.

**Constraints:** No OpenSearch, Bedrock, new AWS resources or paid search service. Idle #F3F9DF, active #FFFFFF with 2px #D1F470 perimeter, circular lime mic where voice already exists, visible keyboard focus, at least 44px touch targets. Existing actual listening/stop/error behavior wins over decorative mockups.

- [ ] Inventory public shared search and legacy/private search selectors (including compact dropdowns, auth, orders, blog, public navigation, Nano Climate, workspace sidebar, global palette, customer, communications, commerce, payments, service, mobile and embedded views).
- [ ] Add failing source and browser acceptance assertions for the approved tokens, idle, focus, typed, clear, voice and result states; retain all behavioral and containment checks.
- [ ] Introduce shared search tokens and update public search and picker styling, microphone presentation, then workspace surfaces and explicit standalone search inputs. Do not add mic where voice is unsupported or change result data.
- [ ] Update old geometry/color assertions only where intentionally superseded. Verify focus contrast, forced colors, narrow/fold/RTL, IME, unsupported/denied speech recognition, empty/partial/error states, exact results, tenant permissions and stable search routing.
- [ ] Run the repository release contract checks, build, browser and workspace verification on the exact candidate revision. Confirm no regression before merging.
- [ ] Use existing GitHub verification/auto-merge and Amplify frontend deployment path; verify the live revision and smoke-test public and authenticated search. No backend or infrastructure changes.

**Release hold:** Until full tests and browser coverage pass, this branch is not ready for production.
