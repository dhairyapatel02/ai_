# Screen-reader checklist (UX-18)

Manual pass with real assistive technology, required before launch and after any change to the
flows below. The automated checks (axe-core in light and dark at 1440 and 390 px, names, roles,
headings, landmarks and live regions by script — [`A11Y_REPORT.md`](A11Y_REPORT.md)) are necessary,
not sufficient. Cross-browser keyboard behaviour runs in CI (`e2e-browsers`: Firefox and WebKit).

**Status at v2.0.0:** not yet run. The build container has no assistive technology, so this pass is
an owner task on real devices (`docs/v2/PROGRESS.md` → P15). Record each run in the table at the
end.

## Setups

| Setup | Version to record | Start | Basics |
| --- | --- | --- | --- |
| **VoiceOver + Safari** (macOS) | macOS, Safari | `⌘ F5` | VO = `Ctrl ⌥`. Rotor `VO U` (headings, landmarks, links, form controls), next heading `VO ⌘ H`, read all `VO A`, interact `VO ⇧ ↓` |
| **NVDA + Firefox** (Windows) | NVDA, Firefox | `Ctrl ⌥ N` | Browse mode by default; `H` / `D` / `F` / `B` next heading / landmark / form field / button, `Ins F7` elements list, `Ins Space` toggles focus mode, `Ins ↓` read all |
| Optional: VoiceOver + Safari (iOS) | iOS | Settings → Accessibility | Swipe right/left, rotor with two-finger twist; check the 390 px layout and the bottom bar |

Use a staging account with seeded-like data (connect a test GitHub account and sync) and one empty
account (no integration yet). Run each flow once with each setup, at 100 % zoom, then the zoom row
at 200 %.

## Pass criteria for every page

- [ ] The page title is announced on load and after client-side navigation (route change).
- [ ] Landmarks: one `main`, the navigation, the banner; the skip link goes to `main`.
- [ ] Headings form an outline: one `h1` naming the page, sections as `h2`.
- [ ] Every control announces a name, a role and its state (pressed, expanded, selected, checked,
      disabled, invalid). No "button" or "link" without a name; icon buttons have a label.
- [ ] Focus is visible, moves in reading order, never lands on hidden content and is never trapped
      (except inside an open dialog).
- [ ] Dialogs, drawers and menus: focus moves in on open, `Esc` closes, focus returns to the opener.
- [ ] Status changes are announced once, politely, without stealing focus; errors are announced
      assertively and say what to do.
- [ ] Charts announce their summary (`role="img"` label) and the "View as table" toggle exposes a
      real table with header cells.
- [ ] Nothing important is conveyed by colour alone (deltas say "up" / "down").

## Flows

### 1. Sign-in (`/sign-in`) — public

- [ ] Page title and `h1`; the GitHub and Google buttons announce their provider.
- [ ] The footer "Privacy notice" link and version are reachable; `/privacy` reads as a document
      with headings, lists and tables (table headers announced).
- [ ] An error (`?error=account_not_linked`) is announced and explains what to do.

### 2. Onboarding (`/onboarding` → connect → pending → repositories → sync)

- [ ] Each step announces its heading and its position in the stepper (current step marked).
- [ ] "Connect GitHub" says it opens GitHub; on return, the pending/approval state is announced.
- [ ] Repositories: the list announces each repository and its included state; bulk actions announce
      their result; the count updates politely.
- [ ] Sync progress is announced at meaningful steps (not every percent), and completion moves the
      user on or offers a clear next action.

### 3. Dashboard (`/dashboard`)

- [ ] Stat cards read value, label and delta with direction in one pass.
- [ ] The period picker announces the current period; changing it announces the new period and the
      content updates without a focus jump.
- [ ] The activity heatmap has a summary and a table alternative.
- [ ] The sync banner and "Sync now" announce queued → running → done.
- [ ] `⌘K` / `Ctrl K` opens the command palette: the input is labelled, results count and the active
      option are announced, `Enter` navigates.

### 4. KPI explain drawer (`/kpis` → "How is this calculated?")

- [ ] The drawer opens as a dialog with a heading naming the metric; focus starts inside.
- [ ] Formula text, value, sample size and "Not enough data" states read clearly.
- [ ] Evidence links are a list; following one and coming back restores focus.
- [ ] Activity item drawer (`/activity` → an item): same dialog rules; "Add as achievement" opens the
      dialog and returns focus afterwards.

### 5. Document generation (`/documents/new/resume`, then the viewer)

- [ ] The options form: every field labelled, required fields and errors announced, the evidence
      preview announced when it loads.
- [ ] "Generate": the streaming status announces start, each finished section (once, politely) and
      completion — not every token. Cancelling is announced.
- [ ] Leaving mid-stream and returning announces the current state.
- [ ] Citations announce what they point to; the citation popover/drawer follows the dialog rules.
- [ ] Edit mode: per-claim fields are labelled; autosave ("Saved, version N") is announced politely.
- [ ] Version list and restore: the restored version is announced; export menu items are labelled
      with their format.
- [ ] Delete → Undo: the toast is announced and the Undo button is reachable before it expires.

### 6. Settings (`/settings/*`)

- [ ] Profile: time-zone combobox is searchable and announces the selection.
- [ ] Integrations: each provider card announces its status (connected, needs reconnection, not set
      up); disconnect confirms in an alert dialog that names the consequences.
- [ ] Notifications: switches announce on/off; digest day and hour are labelled; preview opens as a
      dialog.
- [ ] Privacy & data: export announces when the download starts; delete-account confirmation
      requires the email and announces validation errors; the "Privacy notice" link is reachable.

### 7. Zoom and reflow

- [ ] At 200 % browser zoom (desktop) and at 320 px width, every flow above stays usable without
      horizontal scrolling (data tables may scroll inside their container).

## Results

| Date | Setup (AT + browser + OS versions) | Tester | Flows | Issues found (ISSUES ids) |
| --- | --- | --- | --- | --- |
| — | VoiceOver + Safari | — | 1–7 | not run yet |
| — | NVDA + Firefox | — | 1–7 | not run yet |

File every problem in `docs/v2/audit/ISSUES.md` (category UX) with the flow and setup.
