# DevImpact user guide

DevImpact turns the work you already do — pull requests, reviews, commits and issues — into clear
metrics and into documents you can use: a résumé, a self-appraisal, a promotion case. This guide
covers getting started, what each number means, how the impact score is calculated, documents,
achievements, goals and common questions.

## Getting started

1. **Sign in** with GitHub or Google. If you use both with the same verified email, they become one
   account.
2. **Connect GitHub.** DevImpact asks you to install its GitHub App. You choose which repositories
   it can see, and it only gets **read** access to metadata, contents and pull requests. You can
   change the selection on GitHub at any time.
3. **Choose repositories.** Repositories where you have activity are included by default. Exclude
   anything that should not count (forks, experiments, personal projects).
4. **First sync.** DevImpact imports your history, newest 30 days first, so the dashboard fills in
   within minutes; older months follow in the background. You can leave the page.
5. **Optional sources:** connect GitLab, Jira Cloud or Linear in **Settings → Integrations** (if
   your administrator enabled them). The free plan allows 2 connected sources, PRO allows 4, one
   account per provider.

After that, DevImpact syncs every day, after webhooks from your providers, and whenever you click
**Sync now**.

### Finding your way

- **Dashboard** — this period at a glance: commits, PRs merged, PRs reviewed, impact score, an
  activity heatmap and what to do next.
- **Activity** — every PR, review, commit and issue, with filters. Click an item for details.
- **KPIs** — all metrics by dimension, each with "How is this calculated?" and the evidence.
- **Impact** — your score, its four dimensions and its history.
- **Career** — your year by quarter, with a print view.
- **Documents** — the library and the studios for résumé, appraisal and promotion.
- **Achievements** and **Goals** — your journal and what you are working towards.
- **Settings** — profile, integrations, notifications, privacy & data, plan.

The **period picker** in the top bar (month, quarter, half, year or a custom range of 7–366 days)
applies to every page. Periods follow **your time zone** (Settings → Profile).

Keyboard: `⌘K` / `Ctrl K` command palette, `G` then `D`/`A`/`K`/`C`/`O` to go to Dashboard,
Activity, KPIs, Career or Documents, `A` to add an achievement, `[` to collapse the sidebar, `?` for
all shortcuts.

## KPIs

Every KPI is computed from your stored activity with a published formula — no AI is involved in any
number. Only repositories you included count. Durations are measured in **business hours** in your
time zone (weekends excluded).

| Dimension | Metrics |
| --- | --- |
| Delivery | PRs merged, PR cycle time (opened → merged), active weeks |
| Quality | Small-PR ratio, revert rate, merge rate |
| Collaboration | PRs reviewed, review turnaround, review balance (reviews given vs received) |
| Ownership | Repositories where you both ship and review, repositories contributed to |
| Consistency | Activity spread over the period |
| Issues (Jira, Linear) | Issues completed, story points, issue cycle time — shown for information, never part of the score |

**Not enough data.** A metric based on too few items shows "Not enough data" instead of a
misleading number, and is left out of the score.

**Deltas** compare with the previous period of the same type. For a period still in progress, they
compare with the same point of the previous period ("same point last month").

**Lines of code are never used.** They reward verbosity and punish deletion.

## How are scores calculated?

Your **impact score** (0–100) summarises signals from your activity in the selected period. It is
**not** a judgement of your performance, and it never compares you with other people.

1. **Four dimensions**, weighted **Delivery 30 · Quality 25 · Collaboration 30 · Ownership 15**.
2. **Each metric is mapped to 0–100 against fixed reference ranges** based on public engineering
   research (DORA, Google engineering practices, studies of code review). The ranges
   **saturate**: volume beyond a healthy level earns nothing extra. For example, merged PRs score
   0 → 40 → 60 → 85 → 100 at 0, 2, 4, 8 and 12 PRs per 28 days; more than 12 still scores 100.
3. **Small samples are pulled toward the middle.** A median from 2 reviews is less certain than one
   from 20, so ratio and median scores move toward 50 by `(n × score + 3 × 50) / (n + 3)`.
4. **Missing data is re-weighted, not punished.** A metric without enough data is dropped and the
   rest of its dimension is re-weighted; a dimension without data (usually Quality, when no PRs
   closed) is dropped and the others are re-weighted.
5. **Minimum activity.** No score is shown for periods shorter than 7 days, with fewer than 3 merged
   plus reviewed PRs, or with fewer than 2 dimensions available. The page says
   "Not enough activity in this period to compute a fair score — try a longer period."

| Score | Band |
| --- | --- |
| 0–39 | Low signal |
| 40–59 | Moderate |
| 60–79 | Strong |
| 80–100 | Very strong |

"Low signal" means the data shows little, not that the work was poor: leave, onboarding, design or
mentoring work rarely shows up in Git. Record that work as **achievements**.

The score's version (`impact@2.0.0`) is shown with it. A period's score depends only on that
period's data, so it is reproducible. The full methodology, with every anchor and a worked example,
is [`docs/v2/blueprint/KPI_METHODOLOGY.md`](v2/blueprint/KPI_METHODOLOGY.md).

## Documents

DevImpact writes three kinds of document with Claude: **résumé** bullets, a **self-appraisal** and a
**promotion case**.

1. Open **Documents → New** and choose the type and period, then the options: for a résumé the role,
   bullets or narrative, length and optionally a job description to tailor to; for an appraisal an
   optional self-reflection; for a promotion case your current and target role and optionally your
   career ladder text.
2. **Preview the evidence** — the PRs, reviews, commits, issues and metrics the document will use.
3. **Generate.** The text streams in section by section. You can leave and come back.
4. **Every claim cites its evidence.** Click a citation to see the PR or review behind it. Numbers
   always come from the metrics engine; the model never writes them. Claims the model could not
   support are flagged.
5. **Edit** any claim (citations stay attached; each save is a new version), **regenerate** the
   whole document or one section, and **restore** any earlier version.
6. **Export** as Markdown, plain text, PDF or Word, or copy as Markdown.

Generating the same document from the same evidence returns the existing one instantly and does not
use your quota. The free plan includes 15 generations and 100 quick actions (highlights, achievement
statements) per month; failures and cancellations do not count. **Settings → Plan** shows your
usage.

Your evidence is sent to Anthropic only when you generate something. Turn on **Redact private
repository names** in Settings → Privacy & data to replace them before anything is sent.

## Achievements

The journal for work that Git does not show: an incident you led, mentoring, a design review, a
talk, something you learned. Add one with `A`, from the dashboard, from the command palette, or from
any PR or review ("Add as achievement", optionally with an AI-written statement). Choose a category
(Delivery, Quality, Collaboration, Mentoring, Incident, Leadership, Learning, Other), link evidence
and goals. Documents can use your achievements alongside your activity.

## Goals

A goal has a title, dates and, optionally, a **metric target** such as "PR cycle time ≤ 24 hours" or
"PRs reviewed ≥ 10". DevImpact measures metric goals with the same engine as the KPIs: the current
month for a goal that started this month, otherwise the last complete month. Link achievements to a
goal to show progress that metrics cannot. Mark a goal achieved, missed or archived when it ends.

## Notifications

In **Settings → Notifications**: a **weekly digest** (opt-in; choose the day and hour in your time
zone), "Sync problems" and "Document ready" emails. Every email has a one-click unsubscribe link.
Preview the digest without sending it.

## Your data

- **Export everything** (Settings → Privacy & data → Export): one JSON file with all your data,
  never tokens. Up to 3 times a day.
- **Exclude a repository** (Settings → Integrations): it stops counting within about a minute and is
  never sent to the AI. You can also purge its stored activity.
- **Disconnect a source**: tokens are revoked and deleted; you choose whether to keep or delete its
  activity.
- **Delete your account** (Settings → Privacy & data): everything is deleted at once.

The full privacy notice is in the app at `/privacy` and in [`PRIVACY.md`](PRIVACY.md).

## FAQ

**Why is a PR or commit missing?** Check that its repository is included and that the GitHub App can
see it (GitHub → Settings → Applications → DevImpact → Configure). DevImpact counts commits on the
default branch only; work on other branches counts when it is merged. Click **Sync now** to fetch
changes immediately.

**My numbers look low for a quarter I was on leave.** The score reflects only the period's activity
and never compares you with others. Choose a longer period, and record what Git does not show as
achievements.

**Why does my score change when I exclude a repository?** Scores use included repositories only;
excluding one recomputes your metrics.

**What does "Needs reconnection" mean?** The provider revoked or expired DevImpact's access (for
example, you changed the App's permissions or your password). Your data is kept; click
**Reconnect**.

**Does my manager see my data?** No. v2.0 has no team views; only you can see your account. You
decide what to export and share.

**Is my code sent to the AI?** No. DevImpact never stores source code or diffs. A generation sends
titles, descriptions and commit messages of your selected evidence, plus your metrics.

**Does DevImpact write to my repositories?** No. Every permission is read-only.

**Why "business hours"?** So a PR opened on Friday evening and merged on Monday morning does not
count a whole weekend as waiting time.

**Can I change the period's time zone?** Yes: Settings → Profile → Time zone. Metrics recompute.

**Where do I see the version?** In the user menu and on the sign-in page footer.
