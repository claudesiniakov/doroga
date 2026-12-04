# UI visual QA and interaction verification

Open this reference before claiming completion on a built or redesigned interface.

## Use the best available observation tool

1. **Browser integrated with the agent:** when Antigravity browser tools are active (via `/browser`), open the locally running app; navigate, click, type, scroll, resize; inspect screenshots, DOM and console (and inspect saved PNGs with `read_file`).
2. **Playwright:** use the repo's existing setup if present; otherwise propose/install it if appropriate and authorized. Its value is reproducible E2E checks, screenshots and CI, not automatically sophisticated aesthetic judgment.
3. **Native/mobile:** emulator, device simulator, desktop automation, platform preview. Test the actual OS surface when possible. A browser rendering of a Tauri frontend checks layout but not the full native integration.
4. **Screenshots supplied by user:** useful for critique but not evidence of tested interaction or of the newest code build.

Don't assume every environment exposes a browser. Discover the available tools; explain the missing capability if none can render the result. Never claim a browser session or screenshot that did not occur.

## Verification dimensions

### Visual

- Main screen, one secondary screen, one dialog/panel, one error/empty/loading state (as applicable).
- At least one common desktop width and one narrow viewport for web; representative real aspect ratios for mobile/game; typical resize range for desktop.
- Alignment, baseline rhythm, visual density, visual hierarchy, typographic scale, contrast, text truncation/overflow, affordances, polish, consistency.
- Animations: duration/easing/purpose; loading feedback; reduced-motion preference; performance and jank.

### Functional

- Route/navigation changes, keyboard/focus behavior, primary action, form submit/validation, search/filter, dialogs and dismiss behavior, state persistence if applicable.
- No dead click targets, inaccessible controls, stuck spinners, leaking overlays, critical console errors, or broken links.
- Safe destructive actions and meaningful error recovery.
- Regression test for workflows affected by refactors; run build, lint, unit or integration tests as available.

### Accessibility and robustness

- Keyboard-only main flow, visible focus, semantic elements and labels; acceptable text contrast, high zoom, reduced-motion support and non-color state cues.
- Nontrivial long strings, right-to-left/localization when relevant, empty/error/loading, slow network and mobile connection where possible.

## Playwright in JS/TS web projects

Official setup: `npm init playwright@latest`. Standard run: `npx playwright test`; interactive runner: `npx playwright test --ui`. Prefer existing package manager and conventions over blindly initializing a second test framework.

Suggested **test cases** (adapt selectors and routes to actual code, never invent a passing result):

1. App starts, home/dashboard renders and primary navigation works.
2. User completes the top-value task, including form validation and success feedback.
3. One narrow viewport has no unwanted horizontal scrolling or clipped primary actions.
4. Dialog/menu opens and closes by pointer and keyboard.
5. User sees meaningful empty/loading/error feedback, not a blank screen.
6. Screenshot captured for essential states for visual review and optional visual regression baselines.

Test IDs are useful where accessible-role selectors are unstable, but don't add test IDs everywhere unnecessarily. A passing E2E suite does not mean the design is aesthetically good.

## Iterate and report evidence

Use the loop **render → inspect → identify specific defects → patch → rerender → retest**. Don't stop after the first screenshot if obvious defects remain.

At handoff, report verified evidence concretely:

| Item | Good evidence |
| --- | --- |
| Run | Command and server or preview actually started |
| Visual | Real screenshots or UI observations and viewports |
| Function | Actual flows exercised and pass/fail counts |
| Errors | Console/build/lint/test outcomes |
| Gaps | What you couldn't test and why |

If unable to perform visual checks, tell the user precisely how to enable browser/Playwright/native automation and do not suggest that design polish was verified.
