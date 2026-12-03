# Arcade audit and expansion — 2026-11-30

Scope: production arcade hub, Relay Patrol entry and modes, plus first-party links surfaced from those routes.

## Findings and changes

| Priority | Finding | Result |
| --- | --- | --- |
| High | The arcade's Tools & AI page linked to `127.0.0.1:8787`, which points a public visitor back to their own device. | Replaced it with the deployed `/toolbox/` route and corrected the link label. |
| Medium | Relay Patrol offered three-wave Standard and four-wave Challenge runs, so experienced players had no longer endurance run. | Added a six-wave Holdout mode with its own two-shield rules and separate saved best score. |
| Low | Legacy, unlinked arcade HTML files still contain hard-coded localhost API calls. | Recorded as a follow-up: these files are not linked from the current arcade hub, but their direct routes should be migrated to supported endpoints or retired before they are promoted. |

## Review notes

- The current hub presents Relay Patrol as three distinct choices and retains the existing keyboard and on-screen controls.
- Holdout uses the existing wave engine, best-score validation and storage fallback.
- The source tree includes legacy game files outside the current hub flow; the localhost endpoint references remain limited to those legacy pages.

## Verification

Verification: `npm run test:arcade` passed all 12 suites; lint, build and TypeScript checks also passed. The repo audit script could not spawn Git in this workspace (`EPERM`), and five unrelated backend/provider suites in the full test run exited without diagnostics; arcade suites passed. The Playwright run could not bind its local preview port (`EPERM`), so the new Holdout browser scenario is committed for CI. CI and production deployment remain pending.
