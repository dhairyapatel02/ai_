# DevImpact v2.0 — Accessibility report (P14)

Target: **WCAG 2.2 AA**, 0 serious/critical axe violations on every page and dialog, light and dark,
1440 and 390 px (PRD §8, [TEST_PLAN.md](TEST_PLAN.md) §5). Audited on 2026-12-05 against the
production build (`next build` + `next start`) with the seeded demo user, plus the E2E suite on
`next dev`.

**Result:** the automated and scripted checks pass after seven fixes:
- axe: 0 violations of any impact, including moderate and best-practice rules.
- Lighthouse accessibility: 100 on all 13 main pages, mobile and desktop.
- Keyboard: every dialog and menu traps focus, closes on Escape and returns focus; no focus is
  obscured or missing a visible indicator.
- Reflow at 320 px: clean.

One check could not run in this container: the pass with a real screen reader (VoiceOver, NVDA).
It is logged for P15 (UX-18).

## 1. Method

| Layer | What | Where |
|---|---|---|
| axe in E2E (CI) | `@axe-core/playwright`, tags `wcag2a/aa`, `wcag21a/aa`, `wcag22aa`, serious/critical fail the test | P10–P13 page loops (every page, light/dark × 1440/390) plus **P14 `e2e/a11y-p14.spec.ts`**: command palette, shortcuts, New menu, user menu, info popover, period picker/sheet, mobile More drawer, document actions menu, rename and delete-document dialogs, 404 |
| axe full audit (P14, manual) | All impacts **including moderate/minor and best-practice rules**, 22 routes × light/dark × 1440/390 on the production build | scratch script; results below |
| Lighthouse 13.7.0 | Accessibility category on 13 main pages, mobile and desktop | [PERF_REPORT.md](PERF_REPORT.md) |
| Keyboard pass (scripted) | 45 Tabs from page load on 6 dense pages at 1440 and 390: first stop is the skip link, every stop has a visible focus ring, no stop entirely hidden (5-point `elementFromPoint` test, WCAG 2.4.11). 21 dialog/menu checks: focus moves inside, stays inside for 25 Tabs, Escape returns focus to the opener | scratch script; regressions in `a11y-p14.spec.ts` |
| Screen-reader proxy | One `h1` per page, no skipped heading levels, landmarks named and unique, `aria-live` regions present (toaster, streaming status) | scripted; axe `region`, `landmark-*`, `heading-order` |
| Reflow / spacing / targets | 320 px width (1.4.10); WCAG text-spacing overrides (1.4.12) checking overflow and clipped text; pointer targets < 24 × 24 px without spacing (2.5.8) | scratch script |
| Contrast | Design tokens checked by `npm run check:tokens` (WCAG ratios for every text/surface pair, light and dark); axe `color-contrast` on rendered pages | CI `quality` |

## 2. Findings and fixes

| # | Finding | WCAG | Severity | Fix | Issue |
|---|---|---|---|---|---|
| 1 | Dialogs and sheets opened from state (a button's onClick, a menu item, ⌘K, `?`) dropped focus to `<body>` on close. Radix returns focus only to its own `Dialog.Trigger`. Affected: achievement, goal, delete account, disconnect, KPI explain drawer, activity item drawer, period sheet, command palette, shortcuts | 2.4.3 Focus Order | Serious (keyboard users lose their place) | `useReturnFocus` in the shared `Dialog`, `Sheet` and `AlertDialog` content. It records the opener while the content first renders: Radix skips `onOpenAutoFocus` when an `autoFocus` field already holds focus, as in Rename. A dialog opened from a menu item returns focus to the menu's trigger. Unit test (fails without the fix) and E2E | UX-15 |
| 2 | At 390 px the fixed bottom bar could entirely cover the focused element. Examples: the KPI help button and feed rows on the dashboard, repository switches on Integrations, evidence chips in documents | 2.4.11 Focus Not Obscured | Serious | `scroll-padding-bottom: calc(var(--bottombar-height) + safe-area + 0.5rem)` below `md` (top already had `scroll-padding-top`). E2E Tab-walk regression | UX-16 |
| 3 | Modal dropdown menus set `aria-hidden` on the page while its controls stay focusable (axe `aria-hidden-focus`, serious) | 4.1.2 | Serious per axe. No practical barrier: focus was trapped in the menu | Dropdown menus are non-modal by default. This follows the WAI-ARIA menu button pattern: Escape returns to the trigger, Tab closes the menu | UX-17 |
| 4 | Integrations: the GitHub and GitLab "Repositories" sections had the same landmark name (axe `landmark-unique`) | 1.3.1 | Moderate | Unique heading ids; the heading reads "GitHub Repositories" / "GitLab Repositories" to assistive tech (visually unchanged) | UX-17 |
| 5 | Unsubscribe and other system pages: the wordmark sat outside any landmark (axe `region`) | 1.3.1 | Moderate | Wordmark wrapped in `<header>` | UX-17 |
| 6 | Resume/appraisal/promotion studios overflowed by 50 px at 320 px with text-spacing overrides (grid track minimum) | 1.4.10, 1.4.12 | Moderate | `grid-cols-1` below `lg` | UX-17 |
| 7 | Lighthouse best-practices: console CSP violation from Zod's JIT probe and a missing favicon | — | Minor | Zod `jitless`; brand `icon.svg` (PERF_REPORT) | — |

Before P14 the E2E axe loops already enforced 0 serious/critical on every page. Findings 1–3 are
outside what page-level axe sees: closing a dialog, focus under fixed chrome, and menus being
open. Findings 4–6 were moderate-impact rules the CI gate does not fail on.

## 3. Results after the fixes

**axe, all impacts, 22 routes × 2 themes × 2 widths (88 runs):** 0 violations. Routes:
- dashboard, activity, achievements, goals, kpis, impact, career, career/print;
- documents, documents/new, the resume/appraisal/promotion studios, a document viewer;
- settings (integrations, profile, notifications, privacy, plan);
- sign-in, unsubscribe (invalid token), 404.

Onboarding steps are covered by the axe checks in `onboarding.spec.ts`.

**axe in E2E, dialogs and overlays (`a11y-p14.spec.ts`, 4 runs):** 0 serious/critical. The run
covers the command palette, shortcuts, menus, popover, period picker or sheet, More drawer, the
document actions menu, the rename and delete-document dialogs and 404. It runs in light and dark
at 1440 and 390. The achievement, goal, delete-account, disconnect, KPI explain, activity item and
issue drawers are covered by the P10–P13 loops.

**Keyboard (6 pages × 2 widths, 21 dialog/menu checks):**

| Check | 1440 | 390 |
|---|---|---|
| First Tab stop is "Skip to content" | 6/6 pages | 6/6 |
| Stops without a visible focus indicator | 0 | 0 |
| Stops entirely hidden by sticky/fixed chrome | 0 | 0 (on 5 of 6 pages before fix 2) |
| Dialog/menu: focus moves inside | 13/13 | 9/9 |
| Dialog/menu: focus stays inside for 25 Tabs | 13/13 | 9/9 |
| Escape returns focus to the opener | 13/13 (was 5/13) | 9/9 (was 1 of the 8 measured) |

Menus covered: New, user, document actions. Popovers: info, period picker. Dialogs: command
palette, shortcuts, achievement, goal, delete account, disconnect, KPI explain, activity item,
mobile More drawer, period sheet.

**Structure:** every page has exactly one `h1` and no skipped heading levels. Landmarks:
- banner (top bar), navigation (sidebar or bottom bar, `aria-label="Primary"`), main;
- named sections for repositories and sync history.

Live regions: the Sonner toaster on every page; the document streaming status (`LiveAnnouncer`)
in the viewer and studios.

**Reflow at 320 px:** no horizontal overflow on any route.

**Text spacing (1.4.12):** no overflow. One clipped string remains: "vs same point last month"
under KPI tiles at 1440. It is a `truncate` with the full text in the tile's accessible name and
the KPI explain drawer, so no information is lost. Accepted.

**Target size (2.5.8):** one target under 24 × 24 px: the repository include switch, 32 × 18 at
390. It meets the spacing exception: a probe found no other target inside a 24 px circle centred on
it. No change.

**Contrast:** `check:tokens` passes for every text/surface pair in both themes. axe
`color-contrast` reports 0 on all runs, including the dark theme and disabled/muted text.

**Motion:** animations use Tailwind `animate-in/out` and respect `prefers-reduced-motion`. The E2E
loops run with `reducedMotion: 'reduce'`. No auto-playing or parallax content.

**Authentication (3.3.8):** GitHub/Google OAuth only; no passwords, CAPTCHAs or cognitive tests.

**Dragging (2.5.7):** no drag interactions; résumé bullets are reordered with Move up/Move down
menu actions.

## 4. Not covered here → P15

| Item | Why | Owner |
|---|---|---|
| Real screen-reader pass (VoiceOver + Safari, NVDA + Firefox) on sign-in, onboarding, dashboard, the KPI drawer, document generation (streaming announcements) and settings | No assistive technology in the container; the proxy checks above (names, roles, headings, landmarks, live regions) are necessary, not sufficient | P15 release checklist (UX-18) |
| Firefox and Safari keyboard behaviour (focus ring, `scroll-padding`, `env(safe-area-inset-bottom)` on iOS) | Only Chromium is available here (TEST_PLAN §2) | P15 (cross-browser run) |
| 200 % browser zoom on desktop | Covered indirectly by the 320 px reflow check (400 % equivalent); not run as a separate zoom | P15 |

## 5. Keeping it

- CI fails on any serious/critical axe violation in the page loops and the P14 dialog sweep, in
  both themes and both widths.
- Unit test `return-focus.test.tsx` and the E2E focus-return and bottom-bar tests guard findings
  1–2.
- New dialogs get focus return automatically through `components/ui/dialog|sheet|alert-dialog`;
  new menus are non-modal through `components/ui/dropdown-menu`.
