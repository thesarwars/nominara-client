# schema-rules-corpus.json

Copied verbatim, never edited, from nominara-api `contracts/tools/schema-rules-corpus.json`
(commit 2a55d6cdd108eb4edc7a23edc02fd77f3f049ff5, "STORY-083: structured-data drift corpus for the browser rule copy (AC5, decision 85c)").
SHA-256 of the copied file: 2bececc71c4d0bf4e1bce694937fd4b9202cf06021593955fc1caa065dbd642b

The engine's `{rule_code, severity}` findings are authoritative. `tests/story-083-schema-rules-corpus.test.ts` requires `lib/tools/schema.ts` `check()` to
raise the same set for every case. To refresh: copy the file again from the api commit that changed it and update this note.
