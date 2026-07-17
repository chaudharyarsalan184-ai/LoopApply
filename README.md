# Job Agent

A Node.js + TypeScript backend that scrapes job listings from multiple sources, scores them for fit using Claude, and optionally auto-fills job applications with Playwright.

Two independent but connected components share one Turso (libSQL) database:

- **Scraper** — pulls listings from Greenhouse, Lever, LinkedIn, and Naukri
- **Apply Agent** — scores pending jobs, fills application forms, and submits (or holds for manual review)

Both run as separate scripts, orchestrated by a cron scheduler.

## Tech stack

| Layer | Tool |
|-------|------|
| Runtime | Node.js 20+, TypeScript |
| Database | Turso / libSQL via `@libsql/client` |
| ORM | Drizzle ORM |
| Browser automation | Playwright (Chromium) |
| LLM | Anthropic Claude API |
| Scheduler | node-cron |
| Logging | pino |

## Project structure

```
job-agent/
├── src/
│   ├── db/              # Drizzle schema + Turso client
│   ├── scraper/         # Source scrapers + runScraper orchestrator
│   ├── matcher/         # Claude job-fit scoring
│   ├── apply-agent/     # Form filling + apply orchestrator
│   ├── scheduler.ts     # Cron pipeline
│   └── config.ts        # Typed env config
├── drizzle/             # Generated migrations
├── .env.example
└── drizzle.config.ts
```

## Setup

### 1. Install dependencies

```bash
cd job-agent
npm install
npx playwright install chromium
```

### 2. Configure environment

Copy the example env file and fill in your values:

```bash
cp .env.example .env
```

Required for a minimal Greenhouse-only run:

- `TURSO_DATABASE_URL` — Turso database URL (or `file:./local.db` for local libSQL)
- `TURSO_AUTH_TOKEN` — required for remote Turso; omit for local `file:` URLs
- `ANTHROPIC_API_KEY` — for matcher and apply agent
- `RESUME_TEXT`, `APPLICANT_NAME`, `APPLICANT_EMAIL`
- `GREENHOUSE_COMPANIES` — comma-separated slugs, e.g. `stripe,notion,figma`

LinkedIn and Naukri additionally need credentials and search URLs. See `.env.example` for the full list.

### 3. Run database migrations

Push the schema to your Turso database:

```bash
npm run db:push
```

Or generate and apply migrations:

```bash
npm run db:generate
npm run db:migrate
```

### 4. Run the pipeline

**One-shot (testing):**

```bash
npm run dev:once
```

This runs scraper → matcher → apply agent once and exits.

**Individual modules:**

```bash
npm run dev:scraper   # scrape only
npm run dev:matcher   # score pending jobs only
npm run dev:apply     # apply to fit jobs only
```

**Scheduled (production):**

```bash
npm run scheduler
```

Uses `SCRAPER_CRON` from `.env` (default: every 6 hours). After each scraper run, matcher and apply agent run automatically.

## Database schema

### `jobs`

Every scraped listing. Unique on `(source, sourceJobId)` to prevent duplicates.

| Column | Purpose |
|--------|---------|
| `matchStatus` | `pending` → `fit` or `skip` (Claude) |
| `applyStatus` | `not_applied` → `applied`, `failed`, or `manual_review` |
| `matchReason` | Claude's explanation for fit/skip |

### `application_log`

Audit trail for every apply attempt — **success, failure, or manual hold**. Auto-apply bots fail often (layout changes, captchas, etc.); this table lets you inspect what was submitted and why something broke without re-running the whole batch.

## Scraper sources

| Source | Method | Login |
|--------|--------|-------|
| Greenhouse | Public JSON API | No |
| Lever | Public JSON API | No |
| LinkedIn | Playwright + session reuse | Yes |
| Naukri | Playwright + session reuse | Yes |

Greenhouse and Lever run in parallel. LinkedIn and Naukri run sequentially with randomized delays between actions.

## Apply modes

Per-platform modes via env:

- **`auto`** — fill form and click submit
- **`semi`** — fill form, save screenshot, set `manual_review` (recommended for LinkedIn/Naukri)

## Safety guardrails

These are enforced in code, not just documented:

- Randomized delays (`MIN_DELAY_SECONDS`–`MAX_DELAY_SECONDS`) on LinkedIn/Naukri
- `MAX_APPLICATIONS_PER_DAY` cap checked before and during apply runs
- Every apply attempt logged in `application_log`, including failures
- Playwright `storageState` reused for LinkedIn/Naukri (no fresh login every run)
- All secrets in `.env` only

## Recommended development order

1. Greenhouse scraper → verify jobs in DB
2. Matcher → verify `fit`/`skip` statuses
3. Apply agent on Greenhouse jobs (lowest ban risk)
4. Lever, then LinkedIn/Naukri with `semi` mode first

## Build

```bash
npm run build
node dist/scheduler.js --once
```
