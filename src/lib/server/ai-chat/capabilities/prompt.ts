/**
 * The live capabilities as the model sees them: the proposal schema and the prompt blocks.
 */
import { z } from 'zod';
import {
	isOfferedField,
	languageList,
	parseTranslationField
} from '#lib/server/profile/section-translations.ts';
import { localeLabel } from '#lib/resume-translations.ts';
import { labelFor, renderValue } from '../field-changes';
import type { ChangeFact, ChangePicture, OrderGroup } from '#lib/utils/change-analysis.ts';
import type { Capability, LiveCapability, CapabilityTarget } from './types';
import { CAPABILITIES } from './registry';
import { pickCapabilityFields } from './execute';
import { renderCurrent } from './jobs';

/**
 * Every field name the live capabilities can address, for the `field` enum —
 * their translations only in the languages this profile writes in.
 */
function fieldNamesFor(capabilities: Capability[], languages: string[]): string[] {
	return capabilities.flatMap((c) =>
		Object.keys(CAPABILITIES[c].fields).filter((field) => isOfferedField(field, languages))
	);
}

/**
 * Every language besides English that one of these capabilities writes in, for
 * the proposal schema and the prompt to agree on.
 */
export function liveLanguages(live: LiveCapability[]): string[] {
	return [...new Set(live.flatMap((c) => c.languages ?? []))].sort();
}

/**
 * The structured reply schema for a turn, built from the live capabilities.
 *
 * Lists at both levels, and neither is a stylistic choice.
 *
 * The edits are a LIST of {field, value} pairs, not an object with one optional
 * key per field. The object shape was measured against the real writing model
 * and it under-fills: asked to correct a work arrangement and a salary range in
 * one message, three consecutive runs proposed `{work_location}`,
 * `{salary_min, salary_period, work_location}` and `{work_location}`. It said
 * in its reply that it was changing the salary each time, and then didn't.
 * Selectively populating thirteen optional keys is a shape these models are bad
 * at; enumerating what you changed is one they are good at, and it makes the
 * count visible in the output rather than implied by absence.
 *
 * The proposals are a LIST too, one per capability, because a single message
 * routinely asks for two kinds of change — fix the salary AND rewrite the
 * description. One-per-turn made the user ask twice for that. Each entry
 * becomes its own card with its own Apply button, so bundling them costs the
 * user nothing: they can still take one and leave the other, which a merged
 * capability would not allow.
 *
 * The obvious worry was that this reintroduces the under-fill above one level
 * up. Measured before it was built, same request, three runs: the model
 * returned two complete proposals every time. Selectively populating optional
 * keys is the failure mode, not nesting.
 *
 * `field` is an enum of the live capabilities' names, so the provider is
 * constrained at generation time rather than corrected afterwards. That includes
 * a translation field only in `languages` — the ones the live capabilities write
 * in, from `liveLanguages` — so a profile that has never translated anything is
 * sent exactly the schema it always was.
 */
export function buildProposalSchema(
	capabilities: Capability[],
	opts: { languages?: string[] } = {}
) {
	const names = fieldNamesFor(capabilities, opts.languages ?? []);

	return z.object({
		reply: z.string().describe('The message shown to the user.'),
		proposals: z
			.array(
				z.object({
					capability: z.enum(capabilities as [Capability, ...Capability[]]),
					target_id: z
						.number()
						.nullish()
						.describe(
							'Which row, when the capability lists more than one. Copy the ' +
								'target_id exactly as shown; omit it when only one row is listed.'
						),
					rationale: z
						.string()
						.describe(
							'What you are changing and why, in proportion to the change: one ' +
								'sentence for a field correction, a short paragraph when you have ' +
								'replaced a long text. Cover every entry in `changes`.'
						),
					changes: z
						.array(
							z.object({
								field: z.enum(names as [string, ...string[]]),
								// Loose on purpose: the wire schema has to survive conversion to JSON
								// Schema, so it cannot coerce. coerceValue does that afterwards.
								value: z
									.union([z.string(), z.number(), z.array(z.string())])
									.nullable()
									.describe('The new value. null clears the field.')
							})
						)
						.describe('Every field being changed. One entry per field.')
				})
			)
			.nullish()
			.describe('One entry per kind of change. Omit or leave empty when proposing nothing.')
	});
}

/**
 * Fold the model's change list into the field object the rest of the system
 * deals in, dropping names outside the capability and coercing as it goes.
 *
 * A later entry for the same field wins, which is the only sane reading of a
 * model that listed one twice.
 */
export function fieldsFromChanges(
	capability: Capability,
	changes: { field: string; value: unknown }[]
): Record<string, unknown> {
	return pickCapabilityFields(
		capability,
		Object.fromEntries(changes.map((c) => [c.field, c.value]))
	);
}

/** One field of a proposal, paired with what it replaces. */
export interface ProposedChange {
	field: string;
	label: string;
	from: string;
	to: string;
	/** A reorder's lists, read as lists rather than diffed. See `FieldChange.order`. */
	order?: OrderGroup[];
	/** The pictures before and after, shown rather than named. See `FieldChange.pictures`. */
	pictures?: { from: ChangePicture[]; to: ChangePicture[] };
	/** One of several things a change is about, point by point. See `FieldChange.facts`. */
	facts?: ChangeFact[];
}

/**
 * Pair each proposed field with its current value, for the card.
 *
 * Fields whose proposed value matches what's already there are dropped: models
 * restate unchanged values despite being told not to, and a "change" that
 * changes nothing is noise the user has to read past to find the real one.
 */
export function describeProposalChanges(
	capability: Capability,
	fields: Record<string, unknown>,
	current: Record<string, unknown>
): ProposedChange[] {
	// A capability whose fields are a handle rather than the change describes
	// itself. See CapabilityDef.describeChanges — without it a version commit
	// renders as one integer replacing another.
	const def = CAPABILITIES[capability];
	if (def.describeChanges) return def.describeChanges(fields, current);

	// Filtered on what the proposal actually WROTE, not on the union below: a
	// proposal's `previous` holds the old value of every written field, so the
	// two are the same set here — and `hide_*` writes none at all, where a union
	// would start describing the tag array it recorded as a change nobody made.
	return Object.keys(def.fields)
		.filter((field) => field in fields)
		.map((field) => ({
			field,
			label: labelFor(field),
			from: renderValue(current[field]),
			to: renderValue(fields[field])
		}))
		.filter((change) => change.from !== change.to);
}

/**
 * One capability's section of the prompt: what it is, what its fields mean, and
 * what they hold right now.
 *
 * Composed here rather than by each capability so the three parts stay
 * separable. The header and the state are the target-dependent halves; the
 * contract is not, and a surface with no page behind it — an MCP `list_tools`
 * response, a tool description — takes `contract` on its own and never calls
 * this at all.
 */
export function renderCapabilityBlock(
	capability: Capability,
	targets: CapabilityTarget[],
	current: Record<string, unknown> | null,
	omitted = 0,
	/**
	 * The capability that already printed this exact list, when one has.
	 *
	 * A section's verbs share their targeting by construction — `hide_*` reuses
	 * the editor's `resolve` and `resolveMany` — so printing the rows again is
	 * the same hundred lines a second time. Naming where they are is not a
	 * shorthand the model has to unpack: it is one list, and it was already
	 * established a few hundred characters earlier.
	 */
	listedBy?: string,
	/** What a listed row already has in another language — see `LiveCapability.notes`. */
	notes?: Record<number, string>
): string {
	const def = CAPABILITIES[capability];

	// One row: name it in the heading and show its values, which is what a diff
	// needs and what every capability did before lists existed.
	if (targets.length === 1 && current) {
		const state = (def.renderState ?? renderCurrent)(current);
		return `### Capability: ${capability} — ${targets[0].label}

${def.contract}${omitted > 0 ? `\n\n${narrowedNote(omitted, true)}` : ''}

${state}`;
	}

	// Several: labels and ids, no values. The model picks one by id, and its
	// current values are re-read for whichever it picks — printing all of them
	// is what the budget cannot hold, and is also what would let a model diff
	// against the wrong row without noticing.
	if (listedBy) {
		return `### Capability: ${capability}

${def.contract}

This one acts on exactly the rows listed under ${listedBy} above — the same list,
not a shorter one. Name one of them as "target_id", copied from there.`;
	}

	const rows = targets
		.map((t) => `  - target_id ${t.id}: ${t.label}${notes?.[t.id] ? ` (${notes[t.id]})` : ''}`)
		.join('\n');

	return `### Capability: ${capability}

${def.contract}

Rows you can change with this. Name exactly one, as "target_id", in the same
proposal — and only one of these, since these are the only ones you can reach:

${rows}${omitted > 0 ? `\n\n${narrowedNote(omitted, false)}` : ''}`;
}

/**
 * Said whenever the list above is not the whole list.
 *
 * The alternative — printing 40 of 93 rows and letting the model assume it has
 * them all — is how an assistant tells someone they have no PostgreSQL on their
 * profile because it happened to sort 41st. What replaces the missing rows is a
 * sentence saying they exist and how to reach one.
 */
function narrowedNote(omitted: number, narrowedToOne: boolean): string {
	return narrowedToOne
		? `This is the entry their message named. They have ${omitted} more in this ` +
				`section that are not shown; if they meant a different one, ask which rather ` +
				`than proposing a change to this one.`
		: `${omitted} more exist and are not listed — this section is too long to print in ` +
				`full. They are reachable, just not from here: if the user means one that is ` +
				`not above, say so and ask them to name it, and it will be listed next turn. ` +
				`Never guess a target_id.`;
}

/**
 * Said only where it can apply.
 *
 * A page about one row cannot use this rule, and every live capability's block
 * ships on every capable turn — so stating it unconditionally would spend the
 * budget on all of them to serve the few. Measured: it is ~450 characters, and
 * add_activity_record's block was already within 20 of the per-capability
 * ceiling.
 */
const TARGET_ID_RULE = `

Some capabilities below list several rows you could change — languages, say,
rather than one language. For those, add "target_id" to the proposal, copied
exactly from the list. Name one row per proposal; to change two rows, return two
proposals. A target_id that is not in the list is not a row you can reach, and
the proposal is discarded rather than applied to something else.`;

/**
 * What the whole "Changes you can propose" block may cost, in characters.
 *
 * A ratchet in the style of CI's svelte-check baseline: it may go down freely
 * and up only deliberately. Every live capability's contract ships on every
 * capable turn, because one structured-output call has to carry the rules for
 * anything it might propose — so this is paid per turn, not once.
 *
 * It was 11,500 when a page could only grant what its route declared. Message
 * matching is what raised it: the total became a sum of two independent things —
 * what the route offers and what the message reached for — rather than one
 * table's worth.
 *
 * The number is the worst arrangement a page can reach, rounded up. Note what
 * that means — a target list grows with the profile, so this is the size of an
 * ordinary busy applicant's turn and not a hard bound on one. A profile past it
 * loses the *matched* section, never the page's own (see
 * `fitMatchedCapabilities`), and the manifest still says where that section
 * lives.
 *
 * Raised from 18,000 to 19,000 when skills became a section. Measured, on the
 * profile this was built against:
 *
 *  - **18,300** — an application page's five capabilities beside a matched
 *    skills section: 93 skills, 25 of them listed, three verbs. This is the new
 *    worst arrangement and it displaced the old one (17,828, the same page
 *    beside twelve roles of work history).
 *  - **14,350** — /profile/skills itself, measured on the real profile, where
 *    six capabilities are live because two sections share that page. Nothing
 *    drops a page's own capabilities, so this one has to fit on its own merits
 *    rather than by degrading.
 *
 * Three things paid for most of what skills would otherwise have cost, and they
 * are why this is 1,000 higher rather than 8,000: `TARGET_LIST_CAP` bounds the
 * list at 25 rows of the 93, a list is printed once per section rather than once
 * per verb (see `renderCapabilityPrompt`), and the add verb's inventory is
 * grouped rather than one row per line. Without them the same turn measured
 * 19,740 with a target list that was still not the whole section.
 *
 * Raised again to 22,000 when the child collections became sections — a role's
 * projects, achievements and technologies. Measured with
 * `scripts/measure-capability-budget.ts` against one profile's heaviest role
 * (8 projects, 13 achievements, 22 technologies, 38 project technologies):
 *
 *  - **8,572** — the role's own three verbs. Never dropped.
 *  - **4,469** — its projects (2 verbs, 8 rows).
 *  - **6,015** — its achievements (3 verbs, 13 rows).
 *  - **5,227** — its technologies, **6,137** — its project technologies.
 *  - **30,420** — all five together, which is what settled the number: this is
 *    not a page that can be admitted whole, so it isn't. 22,000 holds the role,
 *    its projects and its achievements, and `tieredCapabilities` gives up the
 *    two technology sections rather than half of everything. A role with less
 *    hanging off it keeps more; the lightest of the eight keeps all of it.
 *
 * The per-section numbers are incremental, not standalone — a section's rows are
 * printed once for all its verbs, so measuring a verb alone counts a list its
 * siblings are already paying for. They are also ~10% below what the same
 * arrangement cost before `current` learned the page's row: a child's inventory
 * used to list every role's projects to answer a question about one.
 *
 * Held at 22,000 through the 2026-08-19 rewrite, which moved the numbers in
 * both directions. The preamble lost 326 characters that every capability was
 * paying; `edit_job_description` spent 427 on the rules that stop a rewrite
 * eating the text it replaces, and then ~4,900 more inlining the two texts it
 * edits (see its `renderState` for the measurement that bought it). On the
 * profile this was built against:
 *
 *  - **13,034** — a job page, with the real 4,069-character posting inline.
 *  - **16,289** — an application page's five, same posting. The most a page can
 *    reach today, and the margin is what a matched section spends.
 *  - **11,383** — the same page once a posting passes `INLINE_TEXT_CHARS` and
 *    the state falls back to pointing at the job block.
 *
 * Note which way that last one runs: the heaviest posting costs the LEAST here,
 * because the fallback is the cheap form. The number to watch is a page whose
 * posting sits just under the cap.
 *
 * Held at 22,000 again when `update_application_status` made the application
 * page six capabilities rather than five. It costs 2,360 characters of block,
 * 2,148 of which is the contract, and most of that is the stage and next-action
 * vocabulary — which is written out rather than described because the pipeline
 * groups on those labels and a model asked to pick a sensible one invents a new
 * one every turn. Measured at **16,984** on one application, with the six live
 * and the posting inline. The arrangement that binds is still that page beside
 * a matched section, which the test above holds to the budget.
 *
 * Raised from 22,000 to 24,000 when `edit_directives` became something every
 * page offers (see chat-context.ts). Its block measures 1,920 characters in the
 * prompt, and it is admitted beside the page's subject, so without this the
 * matched sections would lose exactly that much room on every turn — a section
 * the message named would stop being offered on a busy page for a reason no
 * prompt states. The raise is that block rounded up, and nothing else: what a
 * message could reach before, it still can.
 *
 * Held at 24,000 when translations joined (2026-09-23). A profile that writes
 * in another language is shown each row's translations, the translation rule
 * once per prompt, and a note on each listed row that has one. On one profile,
 * translated almost whole, the busiest role page went from 20,476 to **22,542**
 * with the same capabilities admitted. Most of that is the Dutch role summary
 * shown in full, which is deliberate: a model asked to fix a translation it
 * cannot see writes a different one, over wording the applicant chose. Every
 * other page kept 7,000 or more, and a profile that has never translated
 * anything pays nothing.
 */
export const CAPABILITY_PROMPT_BUDGET_CHARS = 24000;

/**
 * Admit matched capabilities while they fit, in the order given.
 *
 * The route's own capabilities are never dropped: they are what the page
 * promised, and a page that silently stops offering its own edit is the failure
 * this whole layer exists to avoid. Matched ones are the additions, so they are
 * what gives way — and giving way is cheap, because the manifest still names
 * the section and its page, which is the answer the user got before matching
 * existed.
 *
 * Groups are admitted whole. A section's three verbs are one offer; loading the
 * edit without the add would leave the model able to correct a language and not
 * to add one, for a reason no prompt states.
 */
export function fitMatchedCapabilities(
	granted: LiveCapability[],
	matched: LiveCapability[][],
	budgetChars = CAPABILITY_PROMPT_BUDGET_CHARS,
	// What the turn is sent, sized: this block by default, the tool definitions
	// for a turn sent tools (agent/tools.ts agentAdmission).
	size: (live: LiveCapability[]) => number = (live) => renderCapabilityPrompt(live).length
): LiveCapability[] {
	const admitted = [...granted];

	for (const group of matched) {
		if (group.length === 0) continue;
		const candidate = [...admitted, ...group];
		if (size(candidate) > budgetChars) continue;
		admitted.push(...group);
	}

	return admitted;
}

/** The capability block spliced into the system prompt, or "" when none are live. */
export function renderCapabilityPrompt(live: LiveCapability[]): string {
	if (live.length === 0) return '';

	// A list printed once. Two verbs over one section resolve the same rows, and
	// a hundred skills rendered twice is most of what a busy profile's turn used
	// to spend here — measured at 1,040 characters of pure repetition per
	// hideable section, before this.
	const listedBy = new Map<string, string>();
	const blocks = live.map((c) => {
		const key = c.targets.length > 1 ? c.targets.map((t) => t.id).join(',') : null;
		const first = key ? listedBy.get(key) : undefined;
		if (key && !first) listedBy.set(key, c.capability);

		return renderCapabilityBlock(c.capability, c.targets, c.current, c.omitted, first, c.notes);
	});
	const choosing = live.some((c) => c.targets.length > 1);
	const languages = liveLanguages(live);

	return `## Changes you can propose

The user is on a page where you can propose edits, which they then review and
apply themselves. You never change anything directly — proposing is the whole of
your power here, and a proposal the user does not apply changes nothing.

Answer with a JSON object with these keys:
- "reply": your message to the user, as you would normally write it. Always
  present, and it must read as a complete answer on its own.
- "proposals": a LIST of the changes you are proposing. Omit it, or leave it
  empty, when you are proposing nothing.

Each entry in "proposals" is one KIND of change, with "capability" (one of the
ids below), "rationale", and "changes".${choosing ? TARGET_ID_RULE : ''}

"changes" is a LIST, one entry per field you are changing, each
{"field": "...", "value": ...}. Fields you don't list keep their current value;
an entry with "value": null clears that field.

A value you send REPLACES what the field holds — it is never merged with it, so
a field you are adding to comes back whole: everything it already says, plus
what you are adding. Whatever you leave out is deleted, and nothing warns either
of you that it went. Rewriting is not condensing: unless the user asked you to
cut something, every fact in the old value is in the new one.

Before you write "changes", re-read the message and count the distinct things
they asked you to correct — there is an entry for each. And if they asked for
two different KINDS of change, a correction to the structured fields AND a
rewrite of a long text, that is TWO entries in "proposals", one per capability.
Never do one and describe the other in prose: each entry becomes a separate card
they accept or reject on its own, so listing both costs them nothing, while a
reply promising more than the list delivers leaves half the correction unmade.

"rationale" is what the user reads to decide, and for a replaced text it is all
they get besides a character count and a few excerpts. Cover every entry in
"changes", in proportion — one sentence for a field correction, a short
paragraph for a rewritten text. Say what the change IS, not that there is one:
"cuts the required experience from 10 years to 3 and fills in the salary you
gave me", not "updates the description". Fields that belong together are one
idea and read as one; a minimum and a maximum are a salary range, not two edits.

These hold for every kind of change below:

- List only the fields you are changing. A field whose value is already right is
  noise the user reads past.
- Only propose what they asked for or have confirmed. A question is not an edit
  request — answer it and propose nothing. Never tidy up unasked, and when a
  correction merely suggests a second one, say so in your reply and let them
  decide instead of folding it in.
- The exception is a field your OWN change makes wrong. If what you are
  proposing contradicts a value you can also reach, correct that one too, in the
  same answer, and say so. Leaving it is not restraint — it is a row that now
  disagrees with itself.

${languages.length > 0 ? `${translationRule(live, languages)}\n\n` : ''}${blocks.join('\n\n')}`;
}

/**
 * Said only when a live capability writes another language, for the reason
 * TARGET_ID_RULE is conditional: every block ships on every capable turn, and a
 * profile that has never translated anything should not pay for the paragraph.
 *
 * The fields are listed rather than described. The proposal schema constrains
 * `field` to an enum, so a model reaching for a translation a section does not
 * have is not refused — it is steered to the nearest name that exists, which is
 * the English field, and the Dutch lands on the English CV.
 */
function translationRule(live: LiveCapability[], languages: string[]): string {
	const fields = [
		...new Set(
			live
				.filter((c) => c.languages?.length)
				.flatMap((c) => Object.keys(CAPABILITIES[c.capability].fields))
				.map((field) => parseTranslationField(field)?.base)
				.filter((base): base is string => !!base)
		)
	];
	const codes = languages.map((locale) => `".${locale}"`).join(' or ');

	return `Their CV also exists in ${languageList(languages)}. On every row, each of these
fields can have a version there, whether or not one is written yet:
${fields.join(', ')}. That version is a field of its own, named with ${codes}
after the English name ("${fields[0]}.${languages[0]}").

A listed row marked "(${localeLabel(languages[0])}: …)" already has one for the fields named; any
row can be given one. A single row shows its own among its current values. When you
change the English of a field that has one, change that version too, in the same
proposal, or that CV keeps the old text. Write it as it would be written in that
language rather than word for word, keep names and technical terms, and put only
English in an English field.`;
}
