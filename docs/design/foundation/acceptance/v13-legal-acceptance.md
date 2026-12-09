# V13 legal acceptance: open decisions

Flow: sign in, complete required customer information, review Terms and Privacy, record acceptance server-side, continue.

Not implemented because it needs owner decisions first:
1. Which document versions and where the version string lives (e.g. a constant per document).
2. Storage: a DynamoDB record keyed by customer id with `documentId`, `version`, `acceptedAt`, source IP/user agent policy. The record must be written by a Lambda, never trusted from the client alone.
3. Which activities require acceptance (checkout and placing orders; not browsing, not checking existing orders).
4. Privacy notice or consent must appear before the relevant data collection, not only after account setup.
5. Behaviour when a version changes (re-prompt on next transaction).
Terms and Privacy stay public before sign-in.
