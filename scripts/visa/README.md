# Elsewhere Visa review

This change prepares 250 individual guides. The directory replaces the generic buy box. Existing orders and the legacy parent product stay intact. The retired Netherlands Antilles entry has no new product. Some territories may never support a filing service.

## Review state

- The per-SKU release set in src/config/productCheckout.ts is empty. Checkout stays closed even with a valid catalogue price. No draft product has been written to AWS.
- src/content/visaProducts.json stores stable product IDs, SKUs, copy and canonical paths. No supplier data is included. Each mapping uses the SKU as the variant ID, following the existing website convention.
- Each static page has a canonical URL, descriptive title, description and Service markup. The public sitemap is generated from the local export. Keep the review build private. Publication would make these pages indexable.
- Treat quoted DIY guide prices as base prices by default. Add applicable taxes and checkout charges on top unless the owner explicitly requests an inclusive price. The product price of INR 899 is a subtotal. For one guide the existing price resolver returns INR 1,137.10 including GST, Express, Delight and convenience charges. The full basket is priced on the server.
- In the local test an enabled fixture reached checkout authentication with the UAE SKU. The final build has no released SKUs. No payment, refund, catalogue registration or WhatsApp send was attempted.

## Verify in a checkout

Run npm run typecheck, npm run lint, npm run build and node scripts/visa/check-export.mjs from the repository root. The export check targets the closed review state. Install scripts/visa/requirements.txt in a Python virtual environment. Run the following offline checks.

```sh
PYTHONPATH=amplify/functions/shared python scripts/visa/test_visa.py
python scripts/visa/sample.py /tmp/visa-example.pdf
```

The sample uses fictional quote amounts. Never use it as travel guidance. The catalogue script defaults to an account-checked read. Its optional staging mode creates only inactive rows and checks each insert. It has no activation path. Recheck collisions with other catalogue writers paused before staging. Retain the stored IDs when editing copy.

## Order handling for a future release

After payment the customer opens the WhatsApp handoff using their order phone. Staff confirm the chat, order and trip details, check official sources and prepare an itemised quote. This workflow is operator initiated. There is no automated visa advice, fee scraping or automatic quote approval.

Use the field names in sample.py for a private case file outside the repository. Omit the sample flag for a real case. Supply the actual orderId, sku, reviewer, passportCountry, residence, purpose, dates, route, documents, steps, fees, timing, sources, quoteId, filingScope, exclusions, quotePaise (integer INR paise by label), checked and expires (ISO dates in India). No passport scans or numbers. The order and phone come from the server. Do not store real cases or PDFs in version control.

The fulfil.py preview mode takes a case path and --preview with a new private PDF filename. Staff verify the rendered pages, route, official links, charges, taxes and expiry. The send mode additionally needs an authenticated staff session in WECARE_STAFF_TOKEN, approved and whatsappRequested set to true and a valid messaging window. It uses the existing authenticated WhatsApp endpoint. Verify that the intended user controls the order phone before sending. The script checks paid, processing and refund state and requires a single matching unit. Multi-traveller quantities need manual review.

An atomic order claim prevents concurrent sends. A failed or uncertain response leaves the claim in sending. Reconcile it with the message log before any manual retry. Accepted means the messaging service accepted the request. Check the provider delivery receipt separately. No message is sent on preview. Confirm account permissions and test in an isolated environment before any live use.

## Before publication

Review destination serviceability, copy, applicable filing routes and the customer total. Run a sandbox payment, refund and consented document delivery through the configured backend. Check legacy saved carts, external channel projections and customer receipts. Only activate reviewed products and corresponding release entries together. Disable backend sales first to roll back, clear the release entries, restore the previous frontend and retain purchased identities and order records.
