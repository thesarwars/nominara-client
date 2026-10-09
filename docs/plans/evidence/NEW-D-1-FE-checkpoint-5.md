# TRACK-D-FE checkpoint-5: invoices states, cursor-following lists

RED commit (tests only): "test(billing): STORY-075b, NEW-D-1 checkpoint-5 RED" (5 failing).

- STORY-075b FE: Settings > Billing > Invoices now has a skeleton, an error with Retry (a failed GET is never read as "no invoices"), and "No invoices yet" for a never-invoiced workspace. `listInvoices` follows `pagination.cursor_next` (the same silent first-page truncation fixed earlier for the audit log and credit packs).
- NEW-D-1 AC3 FE: `listApiKeys` reads `data[]` and follows the cursor through a shared `readAllPages` (lib/api/settings.ts).
- Client types: the installed @nominara/client predates the api-keys cursor envelope (listApiKeys has no `cursor` query and no `pagination`), so the call is cast (`as never`). A reply with no `pagination` ends after one page, so both the pre-merge bare-list reply and the cursor envelope read correctly. Remove the cast and this note when the client is regenerated after the d-billing merge.
- Gate: `pnpm gate` exit 0 (lint, typecheck, 46 files / 296 tests, build). Not run: Playwright, axe, visual regression.
