# V13 legal acceptance: implementation and release acceptance

The application records versioned Terms agreement and Privacy acknowledgement before gated website transactions. Public browsing, public Terms and Privacy, and verified-identity-only order history remain accessible as designed.

## Implemented source contracts

- The current versions are mirrored between `src/lib/legalDocuments.ts` and the shared server-side `lambda_utils/legal_acceptance.py`. They are identifiers, not automatically derived dates. A material policy revision must update the appropriate identifiers in both files in a coordinated backend/frontend release.
- The customer profile Lambda derives customer identity from the verified session; the client supplies the current document versions, not the customer's identity. The record includes document versions, timestamps and current customer ownership.
- The checkout server checks profile completeness and current acceptance before gated website payment paths. Post-order non-payment services (Leave Review, Track shipment, Referral) are not gated. No client-only acceptance is trusted. Existing order ownership checks remain unchanged.
- Terms agreement and Privacy acknowledgement are separate UI controls; both must be selected before recording. Privacy acknowledgement is not consent to optional processing.
- A privacy notice precedes the collection of sign-in and customer profile details and remains present in Cart. Other data collection surfaces require their own appropriate notices and consent where applicable.
- A stale version is rejected and prompts the customer to reload and review the current documents.

## Release acceptance (not a claim of live verification)

1. Confirm exact deployed Lambda packages for customer profile and checkout match the intended source revision.
2. Test a dedicated non-production account: unaccepted, accepted, stale version, expired session, reclaimed contact, save conflict, and cancelled review. Confirm no transaction is created before server acceptance.
3. Confirm returning accepted customers can proceed, verified customers can read existing orders without delivery details, and public Terms and Privacy stay accessible without sign-in.
4. Review every additional personal-information collection surface and the published versions with the policy owner. Do not introduce blanket consent or force a fresh agreement solely because a design changed.
5. Record browser/device and backend test evidence against the deployed revision.

No document text, URL, version identifier, payment policy, or authorization rule is changed by the UI clarification.
