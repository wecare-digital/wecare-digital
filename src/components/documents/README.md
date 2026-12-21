# WECARE.DIGITAL generated documents

Use `renderDocument.ts` for every product and service PDF except invoices. Keep invoices on their dedicated generator. Files uploaded by customers or delivered as originals retain their original contents.

* Website pages use `DocumentPrint` with a title, category, notice and either plain text or a list of questions. Supply only labels and required flags for a blank worksheet.
* Report buttons use `printReport` inside the active MatterCount report. Mark controls and private fields with `gl-no-print`. Inspect printed output when adding a new report element.
* Offline jobs call `scripts/render-document.cjs` with JSON on standard input. Use title, category, notice and sections containing a heading, lines and an optional newPage flag. The job writes the PDF to standard output using local Chromium and the same renderer as the website.
* Change the header, palette, QR and links in `brand.json` and maintain layout and pagination in `renderDocument.ts`. The website QR must contain only the public homepage URL.

Run `node scripts/check_document_print.cjs` with Playwright Chromium installed. Generate the Visa sample per `scripts/visa/README.md`. Check the page reference, QR destination, policy links and last content line on every page before release.
