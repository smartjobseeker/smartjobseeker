# Smart Job Seeker (OSS)

Open-source SvelteKit (Svelte 5 + TypeScript) app with **Drizzle** ORM, PostgreSQL, and Tailwind. Runs via Docker Compose (`app` + `database` containers).

## Database init

- `npm run dev` — if DB has no `profiles` table, restore from `db-dumps/full.sql` or `db-dumps/smart.sql`; else run Drizzle migrations.
- `npm run dev:reset` — drop all tables, load the dev seed (the reference tables and the test user below), or seed the test user alone when no seed fits.
- `DB_RESTORE=true npm run dev` — drop all tables, restore from backup.

See `package.json` for container-related scripts.

## Branches

`main` is what gets released, and changes only through a pull request that
passed CI: GitHub refuses a direct push. The maintainer's work, whoever or
whatever writes it, is committed to `dev`, one long-lived branch. Everyone else
branches off `main` and opens a PR against it.

- `dev` goes to `main` in one PR per release, from a branch `release/vX.Y.Z`
  taken from it (`npm run release` in the hosted repo makes the branch, opens and
  merges the PR, and merges the branch back into `dev`). A fix for a release under
  way goes on its branch; `dev` goes on with the next one.
- **Merge with a merge commit, never squash or rebase.** Both give the commits
  new ids, and then `dev` and `main` drift apart and the hosted repo's submodule
  pointer names a commit `main` doesn't have. GitHub offers only the merge
  commit.
- After any other PR lands on `main` (a contributor's, Dependabot's), bring it
  into `dev`: `git fetch && git merge origin/main`.
- Never rebase or force-push `dev`.
- Push `dev` after each finished feature or fix; small related fixes can go
  together in one push. Watch its CI run in the background and carry on working.
  If it fails, fixing it comes before anything else. Don't call the work
  CI-checked until the run is green.

## Conventions

- TypeScript strict throughout. Use `npx tsx` (not `node`) and ES Modules `import` (not `require`).
- When removing files, use `rm -f`.
- Drizzle schema: `src/lib/server/db/schema.ts`, which exports the tables from `schema/`. Generate a migration and apply it — dev runs the same files deploy does (`npx tsx scripts/migrate-deploy.ts`). `scripts/check-migrations.ts` proves the files build what the schema describes, and CI runs it. See `drizzle/README.md` and meta-repo CLAUDE.md.

## Nothing personal here

This repo is public, and so is its history: a pushed line stays readable after a
later commit removes it. Code, comments, tests, fixtures, scripts and docs
describe a case in general terms ("an application", "a client", "a freelance
platform", "the user's profile"), and a test that needs a name uses an invented
one: Alex Morgan, Acme Corp, "Home NAS". None of these belong here:

- the owner's job hunt: employers, application ids, rates, contracts,
  interviews, recruiters;
- real profile data, and the output of an eval run on it;
- other people: users' names, emails and profile ids, referees, contacts;
- where anyone lives, and the names of real machines and networks;
- secrets: keys, tokens, passwords, connection strings.

The real case behind a fix goes in the maintainers' private notes, not in a
comment. Test data built from a real profile stays in the private cloud repo,
which is why the golden sets live there. Some older comments still name real
cases: don't copy them, and reword one when you edit near it.

## AI features and `collected_data`

Every AI prompt (in `src/lib/server/ai-chat/prompt-templates/`) is interpolated with `${data}` and `${schema}` from the `collected_data` table. That row is built by `exportProfile()` in `src/lib/server/profile/export.ts` from profile + tech_skills + work_experiences + languages.

- `collected_data` is populated on profile create and lazy-backfilled in `createAndGenerateAiChat`, but it is **not auto-refreshed on every profile edit**. If a user adds a skill and immediately runs an AI feature, they may get a stale snapshot.
- If staleness would be wrong for your feature, call `await exportProfile(profileId)` explicitly before the AI call.
- New AI prompts should use `${data}` (filter via `profileDataFields` if you only need a subset). Don't reinvent profile-summary logic per endpoint.

## Format & tests

```bash
npm run test    # unit (Vitest)
npm run check   # typecheck — svelte-check, NOT raw tsc
```

**New behaviour comes with tests.** A feature gets unit tests for what it does,
and a bug fix gets a test that fails without the fix, in the same commit. Test
the logic, in `src/lib` or a component test. Copy, styling and plain markup need
none. If something can't sensibly be tested, say so when you report the work.

**Prettier is the formatter.** Run `npm run format` freely — the tree is at a
fixed point and CI gates `prettier --check .`, so an unformatted file fails a
PR.

`.prettierignore` keeps it away from generated output. `drizzle/meta/` matters
most: those are drizzle-kit's migration snapshots and `check-migrations.ts`
builds a database from them, so reformatting them would poke at the check
standing between a broken migration history and a deploy.

Two things worth knowing:

- **Prettier is not always idempotent in one pass.** Formatting the tree took
  two: the first split a Drizzle method chain across lines, which changed the
  line-width arithmetic so the second re-collapsed it. If `--check` still
  complains right after `--write`, run it again rather than hand-editing.
- **Never run `deno fmt`.** deno was the previous half-finished answer here.
  It cannot format `.svelte` at all without `--unstable-component`, and with
  that flag it de-indents every `<script>` block to column 0 — including files
  you never touched. `deno.json` no longer configures `fmt`; its `imports`
  alias is unrelated.

**In CI:** four gates, all in `.github/workflows/test.yml`.

| Gate             | Script                | Baseline          |
| ---------------- | --------------------- | ----------------- |
| `svelte-check`   | `ci/check.sh`         | zero — no backlog |
| `scripts/` types | `ci/check-scripts.sh` | zero — no backlog |
| eslint           | `ci/check-lint.sh`    | zero — no backlog |
| prettier         | `prettier --check .`  | zero — no backlog |

**No ratchets are left.** All four gates are at zero and fail on any error:
eslint got there on 2026-09-22, the `scripts/` type check on 2026-09-23 and
`svelte-check` on 2026-09-24. Each started as a count that could only go down
while its backlog was worked off; the history is in the scripts. Reading those
backlogs rather than counting them kept turning up live bugs, which is the
argument for never letting a new one start.

**`state_referenced_locally` is an error in the type gate** (since 2026-09-25,
via `--compiler-warnings` in `ci/check.sh` and `npm run check`). Svelte only
warns when a component reads a prop or state once, where its script runs, and
351 had piled up. Eight were live bugs of one shape: SvelteKit keeps a page when
only `data` or `form` changes (a link to another record on the same route, a
`refreshAll()`, a failed `use:enhance` submit), so a copy taken at mount
showed, and saved, the old value.
When the compiler flags one, pick what you mean. To follow `data`, use a
writable `$derived`, built as `$state` inside a function if you mutate it in
place (see `jobState` in `jobs/[id]`). To seed once on purpose, read through
`untrack(() => …)` next to the reason that holds. An auto-saving editor that
seeds from `data` passes `follow` to its `autoSaveField` or `sectionRows` (a
function reading the stored value out of `data`), so an agent's change, applied
from the chat panel or approved anywhere else, mounts it again.

**Svelte warnings fail the gate too** (since 2026-09-26; `--fail-on-warnings`
in `npm run check`, a count in `ci/check.sh`). The last 68 were a11y and
`<slot>`, and two of them were bugs (confirm dialogs that ignored a click
outside, a label pointing at an id nothing had). Fix what Svelte is right
about. Where it is not, write a `svelte-ignore` and put the reason in its own
comment above it: `svelte/no-unused-svelte-ignore` reads every word of the
ignore comment as a warning code.

**eslint is no longer a ratchet.** It went 1,521 -> 0 between 2026-08-07 and
2026-09-22 and is now a plain gate: any error fails. The `scripts/` type check
followed on 2026-09-23 (189 -> 0 over its life), with the same rule. Do not raise its baseline
to get a PR through — a rule worth disabling is worth disabling on the line,
with the reason next to it. The changed-files reporting is still there, so a
failure names the errors your change added.

**A count taken in the dev app container is not the count CI sees.**
`docker-compose.yml` bind-mounts cloud's billing overlay over OSS's stubs at
`src/lib/server/billing`, `src/routes/api/billing` and `src/routes/(app)/billing`.
It also mounts the hosted service's front page over `src/routes/(site)/(home)`,
so the front door this repo ships is not the one the dev container serves.
Any tool run inside that container reads the overlay; CI reads the stubs. This
has now produced a wrong eslint baseline (1,508 vs 1,521 — the entire gap is
those paths) and a prettier run that reported clean while 13 files were
unformatted.

Measure with `cloud/scripts/check-oss.sh` instead. It runs these same gates in a
throwaway container with only `./oss` mounted, so it reports what CI reports.
Use it before changing any baseline here.

It is also slow — a real `npm ci` every time — and it takes a lock, so two of
them cannot run at once. For a quick answer on the type gate alone, the dev
container works if you give node a little more heap than the default:

```bash
docker compose exec -T -e NODE_OPTIONS=--max-old-space-size=3072 app \
  npx svelte-check --tsconfig ./tsconfig.json
```

At the default (~2 GB) this dies partway through and the gate reports it as a
crash. `svelte-check` is unaffected by the billing overlay, so this number is
CI's number: 88 s, and the same count CI reports.

**Do not raise that number "to be safe."** This host has 7.6 GB and about 3.5 GB
free once the stack is up. A heap larger than free RAM does not fail — node
allocates into swap and the machine stops responding at ~400% CPU until it is
rebooted, which a 6144 default here did twice. The cap is a safety limit, not a
performance dial: keeping it below free RAM is what makes an over-large
type-check abort cleanly instead of taking the box down.

**When a gate goes over baseline it now tells you where.** Both `check.sh` and
`check-lint.sh` list the errors in files the change touched before the full
backlog (`scripts/ci/changed-files.sh` works out which). Before that, "4 new"
was followed by forty errors nobody here wrote, and finding the four meant
re-running eslint file by file.

**A `pre-push` hook runs the quick part before the push**, if you have installed
it: `sjs-ops/scripts/install-hooks.sh`, the same one that installs `commit-msg`.
It runs eslint, prettier and the unit tests that reach a changed file
(`vitest related`). The type check and the full suite are CI's: a type error can
appear in a file the change never opened, so when you change a type others use,
run `npm run check` yourself: once, when the work is settled, in the background.
Don't run any of these after each edit while a feature is still taking shape.
It fails open when the dev stack is down, and `git push --no-verify` skips it.

Nothing remains. The last ten went on 2026-09-22: eight were fixable, and three
of those were casts that had simply stopped being necessary — a property the
query does select, and three sites already narrowed by the `in` check above
them. Two are kept with a disable and the reason beside them, `z.ZodType<any>`
(zod's output parameter is covariant, so `unknown` makes every caller cast) and
`generateChatCompletion<T = any>` (the default is only reached by callers that
chose not to name a shape).

The comment block in `ci/check-lint.sh` is the real history of how, including
the two wrong turns worth not repeating.

Five rules are worth reading rather than counting:

- **`svelte/no-navigation-without-resolve`** — cleared 2026-09-21, and only ONE
  of the 81 was actually fixable: a ternary between two literal paths in
  `+error.svelte`. The rule does no interprocedural analysis, so a helper that
  resolves internally reports identically to one that never heard of
  `resolve()` — `filterUrl()` in `admin/emails` calls `resolve('/admin/emails')`
  on line 83 and all four of its call sites were flagged anyway. Everything else
  was marked, so **a new hit is now genuinely yours**: check you are not in one
  of the marked buckets before adding to it.

  Where the marks went. 27 external URLs (an imported posting, a platform's own
  site, a tunnel live view, a link a user typed into their profile) moved to
  `lib/components/ExternalLink.svelte`, which carries one disable — use that
  component for a new external link rather than a bare `<a>`. The rest are
  marked on the element, with the file's one shape explained once in its
  script. Until 2026-09-26 those 25 files carried a file-scoped disable instead,
  which also hid any new hit in them; do not bring one back.

  How to mark a site. `eslint-disable-next-line` works only when the flag lands
  on the element's first line. It usually lands on an `href` a few lines in,
  and a comment cannot sit between attributes, so wrap the element in
  `<!-- eslint-disable … -->` and `<!-- eslint-enable … -->`, each on its own
  line. Inside a multi-line expression (`use:enhance={() => { … goto(x) }}`) a
  plain `// eslint-disable-next-line` is JavaScript and marks just the line. Two
  traps. Where prettier hugs tags (`><code`), the line an element starts on can
  still be inside its parent's tag, so wrap the parent. And do not close one
  block and open the next between two inline elements: Svelte keeps the
  whitespace on both sides of every comment it drops, so the pair adds a space
  to the DOM. Merge touching blocks. (A file-level disable above `<script>` is
  silently ignored; it has to be inside the script block.)

  When you do migrate one: a route id carries its layout group
  (`/(app)/jobs/[id]`), though a plain pathname is accepted for a static link
  with no params; `resolve` is typed against the generated route union, so a
  path that is not a route fails svelte-check. That is how two dead
  `/admin/job-platforms/[id]/discover` links were found. For files under
  `static/`, the helper is `asset()`.

- **`svelte/no-at-html-tags`** — 8 sites, each re-verified 2026-09-21 and each
  now carrying its reason next to the code rather than in a comment here.
  `renderSafeMarkdown` escapes raw HTML tokens to inert text and allowlists
  http/https/mailto (stripping control characters first, so `java\tscript:`
  cannot slip through); `highlightHtml` escapes all five entities before it
  injects its own `<span>`s, which is what makes rendering imported page HTML
  safe. A new hit is an unreviewed HTML sink, not backlog, and `/p/[slug]`
  renders user-authored content publicly.

- **`svelte/require-each-key`** — an unkeyed `{#each}` mismatches component
  state when a list reorders, and this UI has drag-reordering throughout. Nearly
  all were keyed on 2026-09-17. Key by a value only when it cannot repeat (a
  primary key, a hardcoded list): Svelte 5 throws on a duplicate key. Otherwise
  key by index, which is what an unkeyed block already does.
- **`svelte/prefer-svelte-reactivity`**, cleared 2026-09-17. `$state` does not
  proxy `Map`/`Set`/`Date`/`URLSearchParams`, so this code used to reassign a
  fresh copy after each mutation. Those are now `SvelteSet`/`SvelteMap` in a
  `const`, mutated in place. Do the same in new code, and do not wrap them in
  `$state` — `svelte/no-unnecessary-state-wrap` flags that, and the two rules
  will trade errors back and forth if you satisfy only one.
- **`@typescript-eslint/no-unused-vars`** — cleared, so a hit is yours. **A
  leading underscore now silences it** (`argsIgnorePattern` and friends, set in
  `eslint.config.js` on 2026-09-22): before that the rule's defaults flagged
  `_userId` anyway, which cost 21 errors in the billing stubs alone and forced
  `const { [key]: _, ...rest }` to be written as copy-then-`delete`. Both work
  now. An unused `$props()` name is the component's public shape and belongs to
  `svelte/no-unused-props` instead. Everything else was a dead import or the
  leftover of a replaced feature, and several marked a half-written one.

## Testing with Playwright MCP

Test user (Alex Morgan, profile ID 12, realistic data):

- Email: `alex.morgan@example.com`
- Password: `testpassword123`

Create once after fresh DB, then back up so future restores include it:

```bash
npm run docker:seed:test-user
npm run docker:db:backup
```

Demo persona (Robin Hayes, invented, for screenshots and demos). The test
user above stays thin because the browser tests log in as it; this one has a
full profile, five applications at invented employers with their timelines,
CVs made for three of them, stories and cheat sheets, a salary ask and two
share links. The seed goes through the app's own write paths and calls the
model, so a run costs a few cents. Run on an account that is already there,
it costs nothing: it only adds the salary ask and the share links the account
lacks:

```bash
npm run docker:seed:demo-persona                # prints a generated password once
npm run docker:seed:demo-persona -- --replace   # after changing scripts/fixtures/demo-persona.json
npm run docker:seed:demo-persona -- --erase     # remove it; do this before changing its email address
```

Its Job Matches list and All Jobs hold only its own invented postings: an
account sees the jobs it holds and no others
(`src/lib/server/jobs/job-access.ts`).
