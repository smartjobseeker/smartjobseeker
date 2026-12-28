# Smart Job Seeker

An intelligent job-search and application-management platform: create a detailed
profile once, automatically match it against job listings, and manage your entire
application process with AI assistance.

This repository is the **open-source web application**: the SvelteKit app,
database, matching engine, AI features, and the background worker that matches
jobs and imports them from public career-site feeds. It is one part of a larger
product; the engine that imports job postings from sites with no public feed is a
separate, closed-source component (see [Project components](#project-components)
below).

## Project components

Smart Job Seeker is built from several components. This repo is the open one:

| Component                                | Open?                                                                                                                                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Web app and worker** (this repository) | ✅ open source (AGPLv3)                                                                                                                | SvelteKit app + PostgreSQL: profiles & portfolio, job and application management, AI writing features, and the dashboard that schedules import runs. Its background worker (`scripts/worker.ts`) does the profile↔job **matching** and the **feed import**: it reads public career-site boards (Greenhouse, Lever, Ashby, Recruitee) and job boards that publish their postings (Remote OK, We Work Remotely) into a corpus, and a search task on one of them imports the postings that fit. |
| **Device client**                        | ✅ open source: [`sjs-browser`](https://github.com/smartjobseeker/browser), [`sjs-desktop`](https://github.com/smartjobseeker/desktop) | Runs a real browser on **your own device** and connects to the SJS servers to receive navigation instructions, which it executes locally against the job sites (CDP bridge, live view). `sjs-browser` is a headless/Docker build; `sjs-desktop` is a Tauri desktop app. Both are separate public repos.                                                                                                                                                                                      |
| **Browser import worker**                | 🔒 closed source                                                                                                                       | Runs on the SJS servers. Imports from job sites that publish no feed: decides how to navigate each site, streams those instructions to your device client, and reads the pages it returns with the prompts in this repository.                                                                                                                                                                                                                                                               |

What that means if you run this repo on its own:

- ✅ Profiles & portfolio, application tracking, AI writing, JSON-Resume/PDF
  export, and profile↔job matching, run by the worker in this repo.
- ✅ **Job import from feeds**: search tasks on the career-site and job-board
  feeds, run on demand or on a schedule. Seed the board list once with
  `npm run docker:ats:seed`; the worker sweeps the boards nightly (02:00 UTC,
  `SJS_ATS_SWEEP_HOUR_UTC`), or `npm run docker:ats:sweep` sweeps them now.
- ✅ Adding jobs by hand: paste one posting or several at once on
  `/jobs/import/add`, or through the MCP tools.
- ⚠️ **Browser import is not available**: a search task on a site with no
  public feed needs the closed-source worker. Those sites are not offered when
  you add a task, and a task that is on one says why it does not run.

## Features

### Profile & portfolio

- Comprehensive profiles — work experience, education, skills, projects
- Personal portfolio — responsive showcase of your professional background
- Data export — multiple formats, including [JSON Resume](https://jsonresume.org/)
  with PDF output

### Matching & applications

- **Profile↔job matching** — scores jobs against your profile, with an admin
  dashboard and an optional semantic skill-matching layer
- Application tracking — organize jobs, interviews, and follow-ups
- AI-powered writing — generate cover letters, follow-ups, and thank-you notes
- Interview prep — AI-generated answers to application questions
- Activity logging and file management

### Technical highlights

- Multi-provider LLM integration (e.g. Groq, Anthropic, OpenAI, Gemini, DeepSeek)
- Background job queues (import / match / re-import) backed by Redis
- Type-safe data layer with Drizzle ORM

## Quick start

### Prerequisites

- **Docker & Docker Compose** (the dev environment runs entirely in containers)
- Node.js — only needed for host-side tooling; the version is pinned in `.nvmrc`

### Run

```bash
git clone <repository-url>
cd smart-job-seeker

# Configure environment
cp .env.example .env
# Edit .env with your configuration (DB, JWT secret, LLM API keys, …)

# Start the dev environment (app + worker + database + redis + adminer)
npm run dev
```

This starts:

- **SvelteKit app** — http://localhost:5173
- **Background worker**: matching, feed import and the scheduler
  (`docker compose logs -f worker`)
- **PostgreSQL** — port 5432
- **Redis**: the queues
- **Adminer** (DB UI) — http://localhost:8080

On first run with an empty database, Drizzle migrations are applied
automatically. No sample dataset is bundled with this repository.

## Architecture

### Tech stack

- **Frontend:** SvelteKit 5, Svelte 5, TypeScript, Tailwind CSS
- **Backend:** Node.js, SvelteKit server routes, Drizzle ORM
- **Database:** PostgreSQL (+ Adminer for inspection)
- **Queues:** Redis-backed background jobs
- **AI:** multi-provider LLM abstraction
- **Dev/Ops:** Docker Compose, Vitest

### Key modules (in this repo)

- `src/lib/server/db/` — Drizzle schema and data access (`schema.ts`)
- `src/lib/server/job/`: matching (`matcher.ts`, `match-utils.ts`,
  `match-claim.ts`, `match-trigger.ts`)
- `src/lib/server/worker/` and `scripts/worker.ts`: the background worker (the
  matcher loop, the feed and board queues, the scheduler, run recovery)
- `src/lib/server/ats/` and `src/lib/server/feed/`: the career-site board
  fetchers and sweep, and the feed search task's run
- `src/lib/server/queue/` — background job queues that orchestrate importing and
  matching (`scraper-queue.ts`, `match-queue.ts`, `rescrape-queue.ts`)
- `src/lib/server/ai-chat/` — AI prompt templates and writing features
- `src/lib/server/profile/` — profile export / `collected_data` snapshotting
- `src/routes/` — SvelteKit app and API routes

> The browser that visits job sites runs on your own device via the open-source
> [`sjs-browser`](https://github.com/smartjobseeker/browser) /
> [`sjs-desktop`](https://github.com/smartjobseeker/desktop) clients; the
> closed-source browser import worker on the SJS servers tells it how to
> navigate and extracts the job data with an LLM. That worker is not in this
> repository.

## Development

```bash
# Development
npm run dev                      # start app + worker + database + redis + adminer
npm run dev:reset                # reset the database
npm run docker:cli               # shell into the app container
npm run docker:ats:seed          # seed the career-site boards (once)
npm run docker:ats:sweep         # sweep the boards now instead of at night

# Database (Drizzle)
npm run docker:db:migrate:new    # write a migration for a schema change
npm run docker:db:migrate:deploy # apply it
npm run docker:db:backup         # back up the local database

# Quality
npm run check                    # type checking
npm run test                     # unit tests (Vitest)
npm run format                   # format (Prettier)
```

See the [docs](docs/) directory for more:

- [DEVELOPMENT.md](docs/DEVELOPMENT.md) — development setup and workflows
- [AI_FEATURES.md](docs/AI_FEATURES.md) — AI features and usage
- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — system architecture
- [TESTING.md](docs/TESTING.md) — testing framework
- [POWER_USER_GUIDE.md](docs/POWER_USER_GUIDE.md) — hosting a device for job imports

## Contributing

Issues are welcome; pull requests are not taken yet. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

GNU Affero General Public License v3.0 — see [LICENSE](LICENSE).

## About

Built by **Rik Wanders**, Senior Full Stack Developer.

- **Website:** https://www.rikwanders.tech/
- **GitHub:** https://github.com/rikwandersdev
- **LinkedIn:** https://www.linkedin.com/in/rik-wanders-software
