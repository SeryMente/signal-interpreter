# Cumulative version reconciliation — 0.10.62 / TRA R33

- Runtime baseline: 05dad9819b7ad81a23aa1104bf491171ad88d140 (OBS PR #113), version 0.10.62. No runtime file or package inventory from that candidate has been changed.
- Main observation tree preserved from dbc5cfc0538250dbc7f88f0f6155a7a1eb1d6022; no observation data rewritten.
- Independent TRA source and six test files carried byte-for-byte from becda6c1f7b85c89287dd25b1e1f24c68b15c43c (PR #114). Includes the 350 ms provider lead correction. The old Live Caption overlay, worker integration, popup changes, lab, and manifest changes from PR #114 are deliberately NOT transplanted: they target the retired 0.10.53 architecture. No new runtime activation or audio transfer.
- Existing package job runs the carried-forward synthetic contracts in addition to its existing checks. No provider credential or real provider test is added. The package still contains exactly the existing OBS payload, not the staged TRA modules.
- Retain the two source PRs and all mandatory independent checks. This is a reconciliation draft, not a release or certification. The OBS audit still references retired Live Caption files and needs equivalent coverage reconciliation; the independent gates have startup failures. The TRA browser UI/TAB port, effective provider quota/privacy/authorization, endpoint and real bilingual acceptance remain open.
- The consolidated product version will be advanced only after the runtime integration is complete and all version identity checks are aligned. Do not install or merge this draft based on a package-only PASS.

## Cumulative candidate 0.10.63
The document-bound read-only adapter and broker are now wired on the OBS base. All eight carried runtime modules plus the new adapter enter the verified payload. No provider endpoint, activation, UI capture, or data transfer. The replaced production source-context test asserts the new call-document adapter and preserves its before/after checks; it adds a route-change/no-autonomous-probe test. Live projection, TAB, privacy/cost acceptance and independent gates still pending.
