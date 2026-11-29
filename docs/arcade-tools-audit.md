# Arcade and tools audit — 2026-11-29

Scope: the production website source in `Amazing-Grace-Home-Living/website`, with the arcade hub, Relay Patrol, arcade tools, and public toolbox. This is a source/build audit; a pull request is not a production release.

## Findings and fixes

| Priority | Finding | Result |
| --- | --- | --- |
| High | `/downloads/NexusToolboxExtension.zip` existed in source but its directory was omitted from `dist/`. Source-only link checks missed the published 404. | Build copies `public/downloads/`; browser test checks HTTP 200 and ZIP magic bytes. |
| Medium | Relay Patrol continued combat after the player left the window, consuming shields without input. | Explicit pause/resume control; blur and hidden-page events pause, clear held controls, and cancel the animation frame. Resume resets the clock. |
| Medium | Public toolbox linked the previous `tealchime41` Sites workspace. | Links use the current `gulfnexus` Nexus Toolbox URL returned by connected Sites discovery. |
| Medium | Toolbox punctuation was double-encoded and the arcade tools page repeated the extension card three times. | Readable Unicode, one extension card, and removal of an unrelated placeholder image/request. |
| Low | Setup card advertised an AI guide without verification of its live integration. | Card describes connection guidance without promising a verified AI service. |

## Verification

- `npm ci` completed with the existing lockfile.
- `npm run check` passed: repository audit, ESLint, 146 Node tests, static build, and TypeScript.
- `npm run audit:links`: 28 HTML files, zero missing source targets.
- Chromium: 16 tests across `tests/relay-patrol.spec.ts` and `tests/site-navigation.spec.ts` passed. The installed `/usr/bin/chromium` was selected through a temporary Playwright configuration; that machine-specific configuration is not committed.
- Pause test advanced the browser clock by 60 seconds and confirmed the score/shields and canvas draw count remained unchanged, then resumed play.
- Hub crawl: 14 internal link targets returned successful responses. Four linked arcade/tools routes rendered at 390 px without page exceptions or horizontal overflow.

## Boundaries and follow-up

The source link audit does not validate build output, so keep the new browser download assertion. Host-side execution, LM Studio connectivity, signed-in cloud services, external downloads, and full completion of every campaign were not exercised. Rental content, credentials, Firebase rules, and the private Grace Remote companion are outside this change. Preserve Vercel as the production deployer and verify the deployed routes after merge.

## Relay Patrol follow-up

Completed rounds now retain their best score in browser storage. Saves accept only finite scores within the game's 3,000-point maximum; malformed data is ignored and failed writes show a session-only warning without interrupting gameplay. Escape pauses/resumes from the game board. Browser tests cover a real scored round, completed-round reload, corrupt data, blocked writes, and keyboard pause/resume. All six Relay Patrol/tools tests and the broader navigation suite passed (18 total). `npm run check` still passes all 146 tests, lint, repository audit, build and TypeScript.
