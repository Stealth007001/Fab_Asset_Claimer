# Changelog

## Normal V1.07 and Blaze V1.02 - November 2026 (rate-limit and network release)
Found from a real run: Fab answered with HTTP 429 and asked for a 10-minute break.
- Fab's `Retry-After` (seconds or date) is parsed and always respected, capped at 1 hour.
- Network resilience: every request has a 30 s time-out and up to 3 automatic retries (yellow `[NET]`); if the network
  stays down the script stops with a clear message and still saves its report. Big downloads running at the same time
  (for example an AI tool installer) can cause this.
- WAIT messages tell you not to scroll, click or download while Fab asked for a long break.
Blaze only:
- Presets lowered after the real-world 429: BLAZE = up to 3 at once / 300 ms, FAST = up to 2 at once / 700 ms.
- Soft start: begins with ONE claim and speeds up every 20 s of calm; each pushback lowers the ceiling Blaze will climb
  back to, so it learns the speed Fab accepts.
- If Fab asks for a break of 5 minutes or more, Blaze switches to PATIENT mode immediately.
- Documentation: new troubleshooting rows (the red 429 / AxiosError lines come from the browser and Fab's own page code).

## Normal V1.06 and Blaze V1.01 - November 2026 (security + reliability release)
Security hardening (found in a security review):
- CSV injection fixed: asset titles that start with = + - @ can no longer run as spreadsheet formulas;
  control and text-direction characters are stripped.
- Untrusted data validated: only UUID item IDs and plain offer IDs are accepted, search parameters and cursors are
  checked, and every request is restricted to https://www.fab.com/i/ (egress allow-list).
- Browser storage validated and fail-safe (poisoned or unavailable storage can no longer crash the script).
- Single-instance lock: only one copy (any tab, either edition) can run at a time.
- Report no longer contains the page #fragment; malformed addresses are handled.
- New SECURITY.md, risk register, SHA256SUMS.txt and "verify your download" instructions.
Reliability fixes (assets not being added):
- Refusals are no longer remembered forever: earlier versions could permanently skip items that had only failed once.
- Items that Fab's data merely *flags* as owned are no longer saved to the permanent memory.
- The saved page position is no longer resumed by default (the list is read from page 1; remembered items are
  skipped quickly). Pages with nothing to claim are skipped faster.
- Start-up memory audit: 3 remembered items are re-checked with Fab; a wrong memory is detected and ignored.
- "Why nothing was claimed" explanation, and fabForgetMemory() to reset the memory.
- The page's own search is used even when the page address has no ?is_free=1 (free-only is still forced).
Blaze only:
- If Fab keeps pushing back, Blaze now switches to PATIENT mode (one item every 6-12 s) instead of stopping, and only
  stops if Fab still pushes back at that speed.
- If Fab refuses claims while several run at once, Blaze switches to one claim at a time and retries those items.
- Note: tested against simulated Fab responses, not yet on every live page.

## Blaze V1.00 - November 2026 (new, separate file)
- New fast edition: `Fab_Asset_Claimer_Blaze_V1.00.js` (guide: `docs/Fab_Asset_Claimer_Blaze_V1.00.pdf`).
- Claims several items at once (presets FAST = 2, BLAZE = 4) with no fixed waiting time.
- Self-adjusting speed: slows down and cools off when Fab says "too many requests", speeds up after calm,
  stops after 3 pushbacks within 3 minutes.
- Five layers that skip items you already own; shares its memory with the normal edition.
- Same login check, preview check, colored messages, refresh guard, status box and CSV report.
- Note: tested against simulated Fab responses only, not yet on live pages. Higher risk than the normal edition.
- README: new "Choose your edition" table. Blaze guide uses a red theme and explains the two editions share one repository.

## V1.05 - November 2026
- Live countdown in the on-page status box for every pause, e.g. "Resting, 3:20 left", "Next item in 7 s",
  "Fab asked to slow down - cooling down, 5:10 left", "Preview check - starting in 8 s".
- Status box now shows the action on the first line and Claimed | Owned | Failed on the second line.
- Documentation: new "The Status Box" page with a picture of the box and a table of every message.

## V1.04 - November 2026
- Color-coded Console messages: green = all good, blue = information, yellow = small issue (the script
  keeps going), red = serious problem (the script stopped). The on-page status box border uses the same colors.
- Plain-language activity log: start-up steps 1-4, which item is being claimed, planned rests, what to do next.
- Fixed: the optional "already owned?" check could trigger a red "400 (Bad Request)" line from the browser.
  It now asks in small groups and switches itself off (yellow [SKIP]) if Fab refuses it.
- Stopping the script yourself now shows a calm green message instead of an error.
- Documentation: new "Understanding the Colors" page and a full "Common Bugs & Troubleshooting" section.

## V1.03 - November 2026
- Project renamed from "Quixel Asset Claimer" to **Fab Asset Claimer**.
- Browsers: Chrome, Brave and Firefox (desktop). Browser is detected and written to the report.
- Login check: verifies that Fab accepts your session before the first claim; stops with clear
  fix instructions on HTTP 401/403 or when not logged in.
- CSV session report saved to the browser's Downloads folder after every session (date/time,
  session details, page link, item title/ID/link, status, summary). A session cut off by a refresh or
  closed tab is saved as `..._RECOVERED.csv` on the next run. `fabSaveReport()` saves a snapshot.
- Refresh guard (browser asks before leaving the page) and an on-page status box with a Stop button.
- Skips items already in your library using one bulk request per page when Fab provides the data.
- Note: Brave/Firefox support, the login check and the report were tested against simulated Fab
  responses, not yet on every live page or browser.

## V1.02 - November 2026
- Works on 15 Fab pages: the Quixel Megascans seller page and 14 free-category pages.
- Reuses the page's own search request; backup search built from the page address.
- Preview check (10 s) before the first claim; every search forced to `is_free=1`.
- Skips items flagged as owned; prefers the free licence; per-page saved position.

## V1.01 - November 2026
- First public release (as "Quixel Asset Claimer").
- Fetches each item's real offer ID before claiming.
- Randomized delays, batch rests, exponential backoff on HTTP 429, circuit breakers, session cap.
- Resume support and duplicate skipping via browser localStorage.
- Instant stop with `stopClaim = true`. Added PDF tutorial documentation.
