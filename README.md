# Festival Growth Center: Attendee Growth (Challenge A)

**Rishant Pandey** · RISA Labs Growth APM assignment · City: **Bengaluru**

| Deliverable | Where |
|---|---|
| 3-slide strategy (PDF) | [`docs/Rishant_Pandey_RISA_Growth_Strategy.pdf`](docs/Rishant_Pandey_RISA_Growth_Strategy.pdf) (HTML source: `docs/slides.html`) |
| Working product | **Live demo: https://risa-growth-center-seven.vercel.app** (Vercel + Neon Postgres + Gemini) · local setup below |
| README (research, assumptions, calculations, framework, setup, tools, limitations) | this file |

**In one line:** CampusFest 2025 hit 93% of its visitor goal while spending 55% of its budget on the two channels with the worst cost per visitor. The plan moves that money into group and peer channels and fixes show-up, for **3,300 verified visitors on the same ₹3.0L (+60%)**. The Growth Center runs that plan: it measures the funnel as of any date, diagnoses bottlenecks, labels campaigns SCALE/FIX/CUT, simulates budget moves, manages tasks, and embeds a Gemini copilot that answers from live data through 13 tools and turns insights into tasks after the user confirms.

---

## 1. Run it

### Local (2 minutes)
```bash
cd growth-center
npm install
cp .env.example .env.local        # add GEMINI_API_KEY (free: https://aistudio.google.com/apikey)
npm run dev                       # http://localhost:3000
```
Without `DATABASE_URL`, data is stored in `./.data/store.json`, which persists across restarts. On first run the app seeds itself from `data/original.json`, which is the original assignment workbook converted by `npm run seed:convert`.

### Deploy (Vercel + Postgres, free tiers)
1. Push this folder to GitHub and import it in Vercel (framework: Next.js, root: this folder).
2. Add a Postgres database: either Vercel → Storage → **Neon** (it injects `DATABASE_URL`/`POSTGRES_URL` automatically), or create a **Supabase** project and copy its connection string into `DATABASE_URL`. Tables (`gc_records`, `gc_meta`) are created and seeded automatically on the first request.
3. Add `GEMINI_API_KEY` (optionally `GEMINI_MODEL`). Redeploy. **Tip:** enable billing on the AI Studio key before sharing the link. The free tier allows only ~20 requests/day per model, and each answer uses 1–4 requests; Flash-Lite costs fractions of a rupee per answer.

| Env var | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | for the copilot | Google AI Studio key. Dashboards work without it. |
| `GEMINI_MODEL` | no | Pin a model. Default order: `gemini-3.5-flash-lite` → `gemini-3-flash-preview` → `gemini-3.1-flash-lite` → `gemini-3.5-flash` → … The agent skips models that are unavailable, overloaded, hanging or out of daily quota. |
| `DATABASE_URL` / `POSTGRES_URL` | on Vercel | Durable persistence. Without it a deployed instance shows a "demo storage" banner. |

---

## 2. Product tour (mapped to the brief)

A global **"Snapshot as of" date** drives every number. Metrics are computed as of the end of that day (IST), using the latest eligible history version, with no later record leaking into an earlier snapshot. Use it to replay the campaign, e.g. set it to 2025-03-20 to see pre-event projections and decisions.

| Brief requirement | Where in the app |
|---|---|
| **1. Measure**: funnel, campaign KPIs, targets vs actuals, conversion, budget, projections | **Overview**: KPI cards vs the active target version (goals and budget change on 15 Mar), progress-vs-goal chart (registrations/visitors/identified/spend), identified-people funnel, anonymous top-of-funnel, run-rate projection to event day with the required registrations/day. **Campaigns**: per-campaign funnel, rates vs blend, spend, cost per stage, 7-day flow. |
| **2. Diagnose**: winners, losers, bottlenecks, drivers | **Diagnose**: stage-conversion heatmap vs blend, cost-per-outcome chart, week-over-week drivers, leading indicators of attendance (brochure/question/email signals, registration lead time), recoverable demand (identified-not-registered, abandoned forms), pipeline at risk, gate load, and a data-quality panel. |
| **3. Support decisions** | **Decide & Plan**: SCALE / MAINTAIN / FIX / CUT call per campaign with evidence, plus a **budget simulator** (diminishing-returns response curves, editable elasticity, "optimise same total") and "save as planned budgets". Editable **assumptions** (show rate, walk-ins, elasticity). |
| **4. Manage execution** | **Campaigns** drawer: edit status, owner, planned budget and notes; log/edit daily activity (spend, impressions…); create new campaigns. **Tasks**: kanban/list with owner, campaign, due date, priority, status and overdue flags. **Data**: browse/edit/add/delete any source record, import a changed workbook or CSV, reset to the original. All edits persist, are logged (`activity_log`), and immediately change every metric and copilot answer. |
| **5. AI copilot** (brownie points) | **✨ Copilot** panel on every page, plus "Ask ✨" buttons on insights. Details in §6. |

### Demo workflow (insight → decision → action, with a follow-up and an honest "can't answer")
1. Set the snapshot to **2025-03-20** (pre-event). Overview projects ~1,700 visitors against a 2,200 goal and flags **Creator Partners: CUT** (₹270 per confirmed registration vs ₹144 blended).
2. Open the Copilot and ask: *"Why is Creator Partners flagged and what should we do?"* It calls `get_campaign_performance` and `calculate`, cites the cost ratio and the identified→registered gap, and recommends a cut. Each answer has an expandable evidence trace.
3. Follow-up: *"What if we move ₹20,000 from it to College Partnerships?"* It calls `simulate_budget` and reports the projected change and the method's limits.
4. *"Create a task for Nisha to renegotiate to pay-per-registration by 25 March."* A **Confirm** card appears. Click it, and the task shows up on the Tasks board with an **AI** badge, logged as "copilot (confirmed by user)".
5. Ask *"Which colleges do our attendees come from?"* It checks the data dictionary and says the dataset has no college field, then suggests what to collect and which proxy *is* available.
6. Change data (e.g. Data → `campaign_daily` → edit a spend row, or upload a modified workbook) and ask again. The answer reflects the new numbers, because tools re-read the store on every call.

---

## 3. Metric definitions & data handling

The source guidance contains deliberate traps. Each is handled in `src/lib/analytics.ts`, the single engine used by both the dashboard and the copilot.

| Metric | Definition |
|---|---|
| Identified people | Distinct `person_id` with `person_type = external` and `first_seen_at ≤ as-of`; attributed to the fixed `first_campaign_id`. |
| Engaged (high intent) | Identified people with `brochure_download`, `event_question_submitted` or `registration_start`. |
| Registered | Distinct external people with a registration `≤ as-of`; attributed to the registration's `campaign_id`. A new status version is not a new person. |
| Confirmed / interested / waitlisted / cancelled | Latest `registration_history` version with `effective_at ≤ as-of` (ties broken by `history_id`). |
| **Verified visitors** | Distinct external people with ≥1 check-in where `result = admitted` **and** `verification = verified`, `≤ as-of`. Denied, pending and unverified records, internal/staff/test people, and repeat admissions are excluded. Walk-ins with no campaign appear as *Unattributed*. |
| Show rate | Visitors who had a registration ÷ confirmed registrants. Walk-ins are excluded, so the rate is a true conversion. |
| Spend | Sum of net `marketing_spend_inr` for `activity_date ≤ as-of`; vendor credits are negative rows. |
| Anonymous metrics | Impressions, clicks, reach, sessions and form starts are event counts, **not people**. They are shown separately and never summed as unique reach. |
| Health label | Efficiency = cost per confirmed registration (pre-event) or per verified visitor (post-event), vs the blended attributed rate. **SCALE** ≤ 0.8× with no stage > 5 pts below blend · **FIX** ≥ 1.2× or a stage ≥ 8 pts below · **CUT** ≥ 1.6× · **minimum sample** n ≥ 50 (otherwise "keep testing"). The bottleneck is the stage with the largest negative gap. |
| Projection (pre-event) | Registrations = current + last-14-day pace × days to event. Confirmed = × current confirmed share. Visitors = confirmed × show-rate assumption (75%) + walk-ins (100). Both assumptions are editable and labelled. |

**Deduplication:** identical stable IDs (import retries) collapse at import: `campaign_daily` 2, `registration_history` 4, `checkins` 20 (0 conflicting payloads). The import report shows these counts for any uploaded file.

### Verification
**Copilot, tested live on Gemini (`gemini-3.5-flash-lite`):**
- **Goal tracking:** "How are we tracking vs goals?" gave the 1,697 projection vs the 2,200 goal.
- **Diagnosis:** "Why is Creator Partners flagged?" gave ₹270 vs ₹144 (1.88×) and the bottleneck stage.
- **Follow-up what-if:** "move ₹20k from it to College Partnerships" ran `simulate_budget` (+27 expected visitors).
- **Unanswerable questions:** "Which colleges?" and "Ticket revenue?" both got an explicit "not in the data".
- **Calculation:** the show rate came out as 1,925 ÷ 2,500 = 77.0%, worked out via `calculate`.
- **Task proposal:** "Create a task for Nisha…" produced a Confirm card; after confirmation, the follow-up lists the new task.
- **Changed data:** after adding ₹50k spend to Organic Search, the bot re-read it and changed its label from SCALE to CUT.

**Engine:**
Totals from the app engine were checked against an independent Python implementation (`analysis/metrics.py`) at five snapshot dates. Every figure matched exactly:

| As of | Identified | Registered | Confirmed | Cancelled | Waitlisted | Visitors | Spend |
|---|---|---|---|---|---|---|---|
| 2025-02-15 | 1,055 | 587 | 426 | 30 | 16 | 0 | ₹73,475 |
| 2025-03-15 (revised target) | 2,393 | 1,562 | 1,279 | 107 | 48 | 0 | ₹1,89,575 |
| 2025-04-11 | 3,500 | 2,800 | 2,500 | 183 | 88 | 0 | ₹2,76,500 |
| 2025-04-12 (day 1) | 3,580 | 2,800 | 2,500 | 183 | 88 | 1,430 | ₹2,76,500 |
| 2025-04-20 (final) | 3,625 | 2,800 | 2,500 | 183 | 88 | **2,050** | ₹2,74,000 (after ₹6,500 of credits) |

Also tested: editing a check-in, logging a daily spend row, pausing a campaign and setting a budget all update the analytics; re-importing the original workbook reproduces the original numbers; reset restores the seed; a copilot-confirmed task persists to the store.

---

## 4. Research, sources & assumptions

**Sourced facts**
- CampusFest 2025 attendee dataset (provided; synthetic). All 2025 baselines and per-channel rates.
- Bengaluru Urban has **1,148 colleges**, the most of any district in India (Jaipur #2 at 742). AISHE 2023-24 district data, as reported by [Deccan Herald](https://www.deccanherald.com/india/bangalore-urban-district-tops-list-with-highest-number-of-colleges-1186213.html) and [Careers360](https://news.careers360.com/up-has-highest-number-of-colleges-in-country-followed-maharashtra-karnataka-aishe-report).
- Namma Metro carries **~7.5–8 lakh riders on an average day, with peaks above 10 lakh** (2025). BMRCL figures via [Deccan Herald](https://www.deccanherald.com/india/karnataka/bengaluru/months-after-fare-hike-bengalurus-namma-metro-records-second-highest-daily-ridership-of-908-lakh-3500794).

**Assumptions** (marked "A" on the slides, all editable in the model)
| Assumption | Value | Why / risk |
|---|---|---|
| Students per college | ~700 | Order-of-magnitude average; gives ~8L students in Bengaluru Urban. |
| Priority-1 share of colleges (metro-linked, ≤60 min) | 35% → ~400 colleges, ~2.8L students | Venue at a metro interchange; the stretch target is only 1.2% of P1, so this isn't the binding constraint. |
| Partnered clubs in 2025 | ~25 (not in data) | Used only to describe the scale-up (25 → 60 clubs). |
| Diminishing returns exponent (CPI ∝ scale^e) | base 0.20–0.35 · stretch 0.12–0.35 | Higher for paid channels; lower for under-penetrated group channels. |
| Show-up engine lift | +5 pts (base), +8 pts (stretch) | Email nurture showed 0 effect, so it must be tested with a holdout. Sensitivity: 0 → +10 pts = 2,570 → 2,862. |
| Lead recovery | 15% / 25% of identified-not-registered | ~700 such people and 115 abandoned forms in 2025. |
| Walk-ins | 150 / 250 (2025: 125) | Bigger, metro-adjacent event; on-ground activation. |
| WhatsApp cost | ~₹0.9 per message | For budgeting the show-up engine. |
| Budget | ₹3.0L (same as the 2025 revised plan) | A deliberate constraint, so gains come from reallocation. |

## 5. Calculations (Slide 1 model, `analysis/model.py`)

For each channel *c* with 2025 spend *S₀*, identified *I₀* and stage rates *r₁* (ident→reg), *r₂* (reg→confirmed) and *r₃* (confirmed→attended):

```
CPI₀ = S₀ / I₀
CPI(S) = CPI₀ × (S / S₀)^e                # diminishing returns
Identified = S / CPI(S)
Registered = Identified × min(0.97, r₁ + 0.03)   # +3 pts from recovery flows
Confirmed  = Registered × r₂
Attended   = Confirmed × r₃
Show-up engine  = Σ Confirmed × lift
Recovered       = (Identified − Registered) × recovery_rate × (Confirmed/Registered) × (blended show + lift)
Visitors = Σ Attended + show-up engine + recovered + walk-ins
```

| Channel (base case) | 2025 spend → 2026 | CPI | Identified | Registered | Confirmed | Show | Visitors | ₹/visitor |
|---|---|---|---|---|---|---|---|---|
| College Partnerships | 31k → 70k | 73 | 959 | 892 | 833 | 92% | 763 | 92 |
| Student Referrals | 19k → 40k | 56 | 717 | 633 | 579 | 86% | 498 | 80 |
| Campus Ambassadors | 42k → 55k | 76 | 725 | 650 | 600 | 81% | 487 | 113 |
| Organic Search | 14k → 14k | 48 | 290 | 259 | 233 | 87% | 202 | 69 |
| Community Groups | 16k → 16k | 64 | 250 | 208 | 192 | 89% | 171 | 93 |
| Paid Social (retarget) | 93k → 35k | 69 | 509 | 376 | 320 | 59% | 188 | 186 |
| Creator Partners | 59k → 10k | 65 | 155 | 115 | 95 | 60% | 58 | 174 |
| **Channels total** | 274k → 240k | | 3,604 | 3,133 | 2,852 | 83% | **2,366** | |
| + Show-up engine ₹25k · + recovery ₹15k · + reserve ₹20k · + walk-ins | | | | +70 | +64 | | +143 · +57 · 150 | |
| **Total** | **₹3.00L** | | | **3,203** | **2,916** | | **2,716** | **110** |

The stretch case (same ₹3.0L, with Creators at 0, College 85k, Referrals 50k, Paid 25k, lower elasticities, +8 pts lift, 25% recovery and 250 walk-ins) gives **3,274 visitors at ₹92 each**. Incremental visitors per bet versus the 2025 mix: College +378, Referrals +223, Ambassadors +97, Show-up +143, Recovery +57; Paid −152 and Creators −117 free ₹107k.

**Capacity check:** the 2025 peak was 400 admissions/hour (12 Apr, 18:00; computed in Diagnose → Gate load). Scaled to the stretch target that's ~640/hour, so we need ≥6 scanner lanes at ~110 scans/lane/hour (assumption). That's an operations cost, not marketing. Budget, not demand or venue, is the binding constraint.

## 6. Prioritisation & experimentation

**Framework:** score = incremental visitors per ₹1k of incremental spend × confidence. Confidence (0.5–0.9) reflects how directly 2025 data supports the bet. Then dependencies, overlap and risk are checked before committing budget. Example: College = 378 ÷ 39 × 0.9 = **8.7**; Referrals 223 ÷ 21 × 0.8 = **8.5**; Ambassadors 97 ÷ 13 × 0.8 = **6.0**; Show-up 143 ÷ 25 × 0.6 = **3.4**; Recovery 57 ÷ 15 × 0.5 = **1.9**. Rejected: paid prospecting, creator fees, email nurture as a show-up lever, and celebrity/hoarding/metro media.

**Thresholds** (Slide 3) match the health rules in the app. **Backtest:** the app's own rules, replayed with the snapshot date, flagged Creator Partners as **CUT on 1 Mar 2025** (n = 80 confirmed, 1.9–2.1× blended cost). ₹34.6k was spent on it after that date. Paid Social's opt-out rate rose from 5.4% to 10.4% by 20 Mar, while its show-rate problem (59%) only became visible after the event. This is why opt-out rate is a stop trigger.

## 7. AI copilot design

- **Model:** Google Gemini via REST function calling (`src/lib/ai/agent.ts`), default `gemini-3.5-flash-lite` with low thinking. Typical answers take 3–6 s.
  - **Loop:** up to 10 tool rounds, with the model's thought signatures passed back each round.
  - **Time limits:** a per-call timeout plus a 55 s total budget, to stay under the serverless limit.
  - **Rate limits:** honours `retryDelay` on 429/503, and models whose daily quota is used up are skipped for an hour.
  - **Fallback:** if a model is unavailable or hanging, the agent moves to the next one in the list.
- **13 tools** (`src/lib/ai/tools.ts`), all on the same engine as the dashboard:
  - **Reading data:** `get_overview`, `get_campaign_performance`, `get_time_series` (daily/weekly), `get_diagnostics`, `query_data`, `get_records`. `query_data` is a whitelisted generic group-by/filter/aggregate over any de-duplicated table with as-of filtering; it's what handles unfamiliar questions.
  - **Calculating and planning:** `calculate` (exact arithmetic parser, no `eval`), `simulate_budget` (what-if or optimise).
  - **Context:** `list_tasks`, `get_data_dictionary` (metric definitions plus an explicit "not in data" list).
  - **Actions:** `propose_task`, `propose_campaign_update`, `propose_task_update`.
- **Grounding rules (system prompt):**
  - Every number must come from a tool result, and data is re-queried if it changed.
  - Non-trivial arithmetic goes through `calculate`.
  - Evidence and assumptions are kept separate.
  - Attribution is observational, never causal.
  - When the data can't answer, the copilot says so and suggests what to collect.
- **Execution with confirmation:** `propose_*` tools only create a pending action, shown as a card. Nothing is written until the user clicks **Confirm**, which calls `/api/actions`. The confirmation is then fed back into the conversation so follow-ups know it happened.
- **Transparency:** each answer shows its tool calls and result previews ("evidence"). `GET/POST /api/tools` lists the tools and runs any tool directly (useful for reviewers to verify outputs without the LLM).
- **Follow-ups:** the client sends the last 16 turns; the selected snapshot date is injected as context.

## 8. Architecture

```
Next.js 15 (App Router, TypeScript) ── one repo, deployable to Vercel
├─ src/lib/sheets.ts      table definitions, workbook/CSV parser, IST date normalisation, de-dup
├─ src/lib/store.ts       Postgres (gc_records jsonb + gc_meta) or local JSON file
├─ src/lib/dataset.ts     seeding, version-cached loading, mutations + activity log, import/reset
├─ src/lib/analytics.ts   snapshot engine, health rules, projections, time series, diagnostics, simulator/optimiser
├─ src/lib/query.ts       safe generic query + calculator for the copilot
├─ src/lib/ai/            tool declarations/executors + Gemini agent loop
├─ src/app/api/*          REST routes (snapshot, series, diagnostics, simulate, campaigns, daily, tasks, records, import, reset, settings, chat, actions, tools, meta)
└─ src/components/*       Overview, Campaigns, Diagnose, Planner, Tasks, DataManager, Copilot (Recharts for charts)
```

## 9. Tools used

- **Claude Code** (Anthropic, Claude Opus model) as a pair-programmer for code, analysis scripts and slide drafting. I reviewed the outputs and verified the numbers against the independent Python checks above.
- **Next.js 15.5.29, React 19.1.10, TypeScript, Recharts 3, node-postgres, SheetJS 0.20.3** (from the official SheetJS CDN, because the npm 0.18.5 build has known advisories): open-source, used as libraries; no templates.
- **Google Gemini API** (free tier, AI Studio key) for the copilot.
- **Vercel** (Hobby) and **Neon/Supabase** (free) for deployment and persistence.
- **Python + openpyxl** for the independent metric verification and the strategy model (`analysis/`). Run with `python analysis/metrics.py data/source/CampusFest_Attendee_Growth.xlsx analysis`.
- Microsoft Edge headless to render the slides (`docs/slides.html`) to PDF.

## 10. Known limitations

- **Attribution is single-touch** (recorded source). There's no multi-touch or incrementality model; the simulator's response curves are directional, calibrated on one season.
- Health labels use simple, transparent thresholds. Small campaigns are protected by the n ≥ 50 guard, but week-to-week noise can still flip labels near a boundary.
- Pre-event visitor projections depend on the editable show-rate and walk-in assumptions, and a run-rate model; they don't model late-registration surges, which the 2025 data shows did happen.
- No authentication or roles; all users can edit (fine for a demo, not for production). There's no optimistic locking, so the last write wins.
- **Gemini free-tier quota:** 20 generate requests/day **per model** on a free key. The agent spreads load across several models, but heavy testing can exhaust them; the bot then says so explicitly, and dashboards keep working. Enable billing for a review period. LLM answers can still be wrong. The evidence trace and the `calculate` tool are there to make errors visible.
- The Bengaluru audience sizes rely on stated assumptions (students per college, catchment share), not a census of enrolment.
- Imports replace whole tables (no row-level merge); a CSV must be named after its table.
- `npm audit` still reports a build-time PostCSS advisory bundled inside Next 15; the fix needs a major upgrade to Next 16. The runtime CVE that Vercel blocks (CVE-2025-66478) is patched in 15.5.29.
