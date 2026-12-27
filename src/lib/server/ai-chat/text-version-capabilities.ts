/**
 * Writing a new version of a text the applicant is drafting, without changing
 * what the text currently says.
 *
 * ## Why this is additive, which is the whole design
 *
 * A letter, an answer, a story and a cheat sheet each keep an append-only trail
 * beside them (`entity-versions.ts`), and the app's own AI editor never writes
 * the committed column: `application-letter-followup.ts` records a version and
 * stops. The applicant commits by saving one, from a timeline that shows the
 * diff and offers a delete on every entry. That delete is a rewind: it removes
 * the entry and every one after it, which is why nothing here ever suggests it.
 *
 * So a version written from here replaces nothing. It arrives where the
 * editor's own proposals arrive, labelled as having come from a connected app
 * (`agent_revision`), and the text on the letter is whatever it was until a
 * person decides otherwise. That is why these are `add_` verbs and Tier 1 —
 * additive, reversible, visible — rather than the Tier 2 an overwrite of
 * authored prose would earn. The propose-then-confirm step is not bolted on
 * here; it is the mechanism the feature already had.
 *
 * A letter's and an answer's text follows its versions (`$lib/texts/text-marks.ts`),
 * so there the version is recorded as waiting, the app's own assistant's as well.
 * Only a text that said nothing yet says this from then on.
 *
 * ## Approving one is using it
 *
 * On a key that asks before every change, and past the hourly limit, the version
 * is a request instead (`mcp/requests.ts`). The applicant reads the whole text on
 * that card, next to what it says now, so their yes makes it the text: asking for
 * a second one on the text's own page was two approvals of one thing. A final letter
 * or answer is a draft again then, as when they press "Use" on its page. One that was
 * sent only gets the version, and the card says so.
 * What the card showed as the old text is checked again when they approve.
 *
 * ## Generated, for the reason the profile sections are
 *
 * Four kinds, one verb, one shape: read the text, append a version, say where
 * it is waiting. Hand-writing that four times would be four copies of one
 * contract drifting apart at three of them. What differs between the kinds —
 * how a row is scoped to a profile, which column holds the text, where a person
 * opens it — is declared once in `texts/profile-texts.ts` and read from there.
 *
 * ## What they deliberately cannot do
 *
 * **Commit.** Nothing here makes a version the live text without the applicant,
 * for the same reason there is no undo tool on this server: an agent that can
 * approve its own proposal has not been through an approval.
 *
 * **Create the text itself.** These verbs reach a row that exists and do
 * nothing else. Starting one is a separate verb, in
 * `text-create-capabilities.ts`, which names the row (a title, a letter's type,
 * a question as the employer asked it) and may carry its first text, recorded
 * as a version by the same rules as here. Proposing versions of things
 * nobody asked for is how a timeline fills with work nobody wanted, and the
 * guard against it is the duplicate check on the create rather than the
 * absence of one.
 *
 * **Rewrite what it has not read.** A text longer than one `read_text` slice is
 * refused rather than rewritten from the part that fit — see `validate`.
 */

import {
	buildConversation,
	ensureBaselineVersion,
	readVersion,
	recordVersion,
	VERSIONS_MAX,
	summarizeMarks,
	type VersionSource
} from './entity-versions';
import {
	isNamedKind,
	nameUnnamedText,
	restoreText,
	TEXT_KINDS,
	TEXT_KIND_NAMES,
	textPartsImage,
	TEXT_READ_CHARS,
	readOwnedText,
	summarizeTextVersions,
	type TextKind
} from '#lib/server/texts/profile-texts.ts';
import { parseStarMarkdown, serializeStarMarkdown } from '#lib/interview/star.ts';
import { unuseVersion } from '#lib/server/texts/version-marks.ts';
import { markedEntries, textStatus, waitingVersions, wentOut } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';
import type {
	CapabilityActor,
	CapabilityDef,
	CapabilityTarget,
	WriteContext
} from './capabilities';

/** The provenance every version written from this server carries. */
const AGENT_SOURCE: VersionSource = 'agent_revision';

export type TextCapability = `add_${TextKind}_version`;

export const TEXT_CAPABILITY_NAMES = TEXT_KIND_NAMES.map(
	(kind) => `add_${kind}_version` as TextCapability
);

/** The kind a capability writes, from its name. */
export function kindForTextCapability(capability: TextCapability): TextKind {
	return capability.slice('add_'.length, -'_version'.length) as TextKind;
}

export function isTextCapability(name: string): name is TextCapability {
	return (TEXT_CAPABILITY_NAMES as string[]).includes(name);
}

/**
 * The wire names one kind's fields go by.
 *
 * Prefixed for the reason every capability's fields are: the chat merges every
 * live capability's fields into one object for the provider, and four
 * capabilities all offering `content` would be one collision waiting for two of
 * them to be live at once.
 */
export function textFieldNames(kind: TextKind): { content: string; note: string; title: string } {
	return { content: `${kind}_content`, note: `${kind}_note`, title: `${kind}_suggested_title` };
}

/**
 * The text as it stands, for a capability rather than for a reader.
 *
 * `readProfileText` answers a larger question — the trail, a slice, an offset —
 * which is what a read TOOL needs and more than `current` wants: this is asked
 * on every call, including the ones that end in a refusal.
 *
 * `text` follows the same rule the app's own revision path does: the newest
 * version's content, falling back to the committed column. `latest_is_current`
 * carries the difference between the two, which is the fact that decides
 * whether proposing anything is useful at all. A version that is waiting on a
 * letter or an answer is not its text, and comes apart as `waiting_text`. One the
 * app's own AI wrote is what the assistant goes on from, so it comes apart once
 * more, as `draft_text` (`workingVersion`).
 */
async function currentState(
	kind: TextKind,
	target: CapabilityTarget,
	actor: CapabilityActor
): Promise<Record<string, unknown>> {
	const row = await readOwnedText(kind, target.id, actor.profileId);
	if (!row) return { text: '', chars: 0, versions: 0, latest_is_current: true };

	const [trail, marks] = await Promise.all([
		summarizeTextVersions(kind, [target.id]).then((all) => all.get(target.id)),
		row.marks ? summarizeMarks(TEXT_KINDS[kind].versions, [target.id]) : null
	]);
	const committed = row.committed ?? '';
	const newest = trail?.latest?.content ?? '';
	const waiting = trail?.waiting?.content ?? '';
	const working = trail?.working?.content ?? '';
	const text = newest || committed;

	return {
		text,
		chars: text.length,
		versions: trail?.count ?? 0,
		latest_is_current: !waiting && (!newest || newest.trim() === committed.trim()),
		marks: !!row.marks,
		committed,
		...(marks ? { status: textStatus(committed, marks.get(target.id) ?? []) } : {}),
		...(marks && wentOut(marks.get(target.id) ?? []) ? { went_out: true } : {}),
		...(waiting ? { waiting_text: waiting } : {}),
		...(working && trail?.working?.id !== trail?.latest?.id ? { draft_text: working } : {})
	};
}

/** The longest note an app keeps beside its version. */
const NOTE_MAX = 4000;

/**
 * What approving this version does, as its request records it: the text it takes
 * the place of, under the field that replaces it, or the mark that keeps the text
 * as it is. A request that said it only adds goes on only adding, whatever has
 * happened since: that is what the applicant said yes to.
 */
function approvalImage(
	field: string,
	current: Record<string, unknown>,
	context: WriteContext | undefined
): Record<string, unknown> {
	if (!context?.approval) return {};
	const { stored } = context.approval;
	if (stored && !(field in stored)) return stored;
	if (current.went_out) return { status: current.status };
	return {
		[field]: typeof current.committed === 'string' ? current.committed : '',
		...(current.status === 'final' ? { status: 'final' } : {})
	};
}

/**
 * Normalize a proposed version the way the editor would store it.
 *
 * Only a story needs it: its trail carries canonical STAR markdown, and a
 * version that is not canonical cannot be compared with the story's own columns
 * — which is how the timeline decides whether a version is the live one. Text
 * with no recognizable heading degrades to the whole blob in Situation rather
 * than being dropped, which is `star.ts`'s rule and not this file's.
 *
 * Exported for `text-commit-capabilities.ts`, which asks the same question from
 * the other end: whether a version in the trail is the text the row already
 * holds. Two copies of this would answer that differently for exactly the kind
 * it exists for, and the disagreement would read as a story that can never be
 * committed because it never matches itself.
 */
export function normalizeForKind(kind: TextKind, content: string): string {
	return kind === 'story' ? serializeStarMarkdown(parseStarMarkdown(content)) || content : content;
}

/** What this kind is, said once, in the terms its own editor uses. */
function subjectFor(kind: TextKind): string {
	switch (kind) {
		case 'question':
			return (
				`The answer to one application question. Read the question itself — it comes ` +
				`back from read_text as "prompt" — before writing to it: an answer is judged ` +
				`against what was asked, and that is the only place the asking appears.`
			);
		case 'story':
			return (
				`One STAR story from the profile's Stories. Its sections are headed "## Situation", ` +
				`"## Task", "## Action", "## Result" and "## Reflection" — write the whole ` +
				`document with those headings, in that order, omitting a heading whose section ` +
				`is empty. Text under no heading is kept rather than dropped, but all of it ` +
				`lands in Situation, which is rarely what you meant.`
			);
		case 'post':
			return (
				`One blog post for the applicant's portfolio site, in markdown and their ` +
				`first-person voice. Write only from what they told you or what the post ` +
				`already says: no events, results or opinions of your own. Leave out client ` +
				`names, an employer's internal systems and confidential figures unless they ` +
				`said these are public. A version does not publish it; that is theirs to do.`
			);
		case 'cheat_sheet':
			return (
				`One interview cheat sheet from the profile's Cheat Sheets. Not the letter whose type is ` +
				`also called "cheat sheet": that one is a letter on an application, and ` +
				`add_letter_version writes it.`
			);
		default:
			return (
				`One letter on an application: a cover letter, an email about the ` +
				`application, or the letter-shaped cheat sheet written on the same tab.`
			);
	}
}

function contractFor(kind: TextKind): string {
	const noun = TEXT_KINDS[kind].noun;
	const { content, note } = textFieldNames(kind);

	return `${subjectFor(kind)}

**This adds a version and removes none.** The applicant compares it with the
earlier ones in the timeline and picks the one they want. The text says what it
said until they use the version. Only a text on an application that was still
empty takes it at once, as a draft; the result says which happened. If it
needs their approval, approving it also makes it the ${noun}.
Report it that way: you wrote a version for them to look at, not a ${noun} you
have finished or updated.

**Never suggest deleting a version, in "${note}" or anywhere else.** Unused
versions stay as history they can go back to, and a delete there is a rewind: it
removes every version after it too, so "use the new one, delete the old one"
deletes the new one as well.

Fields:
- "${content}" is the COMPLETE new text and is REQUIRED. Not a diff, not the
  paragraph you changed, not instructions for changing it — what you send is the
  whole version, and anything you leave out is missing from it. The applicant
  sees exactly that, as a deletion, in the diff.
- "${note}" is what you changed and why, in a sentence or two. It appears beside
  the diff where the app's own editor puts its notes. Write it for them: it is
  the difference between a version they can judge at a glance and one they have
  to reverse-engineer.

Before writing one:
- Call read_text and read what the ${noun} says now. A rewrite of something you
  have not read is a guess and reads like one.
- Read what it is answering: read_job for what the employer asked, and
  read_profile_section for what the applicant actually has. A ${noun} improved
  without either is prose polishing.
- Check "latest_is_current". False means a version is already waiting that
  nobody has taken. Say so and stop rather than stacking another on top of it —
  two unread proposals are not twice the help.

Rewriting a whole text loses material, reliably and regardless of how the
instruction is worded: a measured tenth to a quarter of the concrete detail goes
missing when a model is asked to rewrite a passage. Carry over every number,
name, date and claim the text holds now unless you are cutting it deliberately,
and say in "${note}" what you cut. Never add a fact the applicant's own record
does not support — rewording what they wrote is yours to propose; an employer,
a date or an achievement is not.`;
}

function capabilityFor(kind: TextKind): CapabilityDef {
	const def = TEXT_KINDS[kind];
	const { content, note, title } = textFieldNames(kind);

	return {
		title: `Write a new version of a ${def.noun}`,

		// Addressed by id, never by page entity: MCP resolves through
		// `mcp/entities.ts`, and the chat, on the page of a letter or an answer,
		// through `open-text.ts`. Neither falls through to this.
		resolve: async () => null,

		authorize: async (target, actor) =>
			(await readOwnedText(kind, target.id, actor.profileId)) !== null,

		current: (target, actor) => currentState(kind, target, actor),

		// The title is the chat's alone (open-text.ts): a text started in the app
		// has a placeholder for one, where a connected app names what it starts.
		fields: {
			[content]: 'string',
			[note]: 'string',
			...(isNamedKind(kind) ? { [title]: 'string' as const } : {})
		},

		// The text, and not the note. A version with no text is not a smaller
		// version; there is nothing to put in the timeline. Saying so in the schema
		// is what stops the call being made rather than refused.
		requiredFields: [content],

		contract: contractFor(kind),

		renderState: (state) => {
			const chars = Number(state.chars ?? 0);
			const versions = Number(state.versions ?? 0);
			if (chars === 0) return `The ${def.noun} is empty.`;
			return (
				`The ${def.noun} is ${chars} characters over ${versions} ` +
				`${versions === 1 ? 'version' : 'versions'}.` +
				(state.latest_is_current === false
					? ` The newest version is not what the ${def.noun} holds — the applicant has ` +
						`not taken it yet, so do not propose another.`
					: '')
			);
		},

		validate: (fields, state) => {
			const raw = fields[content];
			const proposed = typeof raw === 'string' ? raw.trim() : '';
			if (!proposed) {
				return { ok: false, error: `The version has no text — "${content}" is required.` };
			}

			if (proposed.length > TEXT_READ_CHARS) {
				return {
					ok: false,
					error:
						`That is ${proposed.length} characters, and a version from an app is at most ` +
						`${TEXT_READ_CHARS}, which is what one read returns.`
				};
			}
			if (typeof fields[note] === 'string' && fields[note].length > NOTE_MAX) {
				return { ok: false, error: `"${note}" is at most ${NOTE_MAX} characters.` };
			}
			if (Number(state.versions) >= VERSIONS_MAX) {
				return {
					ok: false,
					error:
						`This ${def.noun} has ${VERSIONS_MAX} versions, the most it can keep. The ` +
						`applicant deletes some in the app first (${def.collection.path}).`
				};
			}

			const existing = typeof state.text === 'string' ? state.text : '';

			// Refused rather than truncated. A text this long came back from
			// read_text in slices, so a rewrite of it is a rewrite of the first
			// slice, and everything past it would disappear from the version with
			// nothing saying so.
			const drafted = typeof state.draft_text === 'string' ? state.draft_text : '';
			const longest = Math.max(existing.length, drafted.length);
			if (longest > TEXT_READ_CHARS) {
				return {
					ok: false,
					error:
						`This ${def.noun} is ${longest} characters, longer than the ` +
						`${TEXT_READ_CHARS} one read returns — a version written from here would ` +
						`drop everything past the part you could see. The applicant edits it in ` +
						`the app (${def.collection.path}).`
				};
			}

			// Line endings folded with the trim, because a version that differs from
			// the text only in CRLF is not a proposal — it is the same words, and
			// letting one through is what put a "waiting version" on a sheet that
			// already said it. See same-text.ts.
			const version = normalizeForKind(kind, proposed);
			if (sameText(version, existing)) {
				return { ok: false, error: `That is word for word what the ${def.noun} already says.` };
			}
			const waiting = typeof state.waiting_text === 'string' ? state.waiting_text : '';
			if ([waiting, drafted].some((text) => text && sameText(version, text))) {
				return {
					ok: false,
					error: `That is word for word the version already waiting for the applicant.`
				};
			}

			return { ok: true };
		},

		apply: async (target, fields, current, actor, context) => {
			const proposed = normalizeForKind(kind, String(fields[content]).trim());
			const written = typeof fields[note] === 'string' ? fields[note].trim() : '';

			// A text written before the trail existed has no version rows, so without
			// this the agent's version becomes the ONLY one and the applicant's
			// original is nowhere in the timeline it is diffed against. It no-ops
			// once any version exists, which is why passing `current.text` is right:
			// with an empty trail that IS the committed column.
			await ensureBaselineVersion(
				def.versions,
				target.id,
				typeof current.text === 'string' ? current.text : null
			);

			const approved = !!context?.approval && content in approvalImage(content, current, context);
			const { id: version, waiting } = await recordVersion(def.versions, {
				entityId: target.id,
				content: proposed,
				// The app's own assistant writes as the page's editor does.
				source: context?.source === 'chat' ? 'ai_revision' : AGENT_SOURCE,
				approved,
				// Only from the app's own chat: `userRequest` renders as the
				// applicant's own message in the timeline, editable and resendable, and
				// what they asked an outside agent for was not said here. The same
				// mistake was made once with review turns; see
				// application-letter-followup.ts.
				...(context?.turn
					? { userRequest: context.turn.request, aiChatId: context.turn.aiChatId }
					: {}),
				aiFeedback: written || null
			});

			const name = typeof fields[title] === 'string' ? fields[title].trim() : '';
			if (name && isNamedKind(kind)) await nameUnnamedText(kind, target.id, name);
			// Without marks nothing follows the versions, so the text is put there.
			if (approved && !current.marks) await def.setText(target.id, actor.profileId, proposed);

			// `waiting` for `appliedNote`, which cannot read what the text said before,
			// and the version for the chat's receipt and for `revert`.
			return { ...target, version, ...(waiting ? { waiting } : {}) };
		},

		beforeImage: async (target, current, actor, _fields, context) => {
			const image = approvalImage(content, current, context);
			return content in image
				? { ...image, ...(await textPartsImage(def, target.id, actor.profileId)) }
				: image;
		},
		// The text it would replace. One that has been sent since has none, which counts
		// as changed too. And its mark: one marked final since is not the draft the
		// request was shown to replace.
		guardedKeys: [content, 'status'],
		// A version is the complete text, so asking again is other wording for it.
		waitingRequests: 'replace',

		approvalNote: (previous) => {
			if (content in previous) {
				if (previous.status === 'final') {
					return (
						`Approving makes this the ${def.noun}, in place of the version you marked final. ` +
						`It is a draft again until you mark this one.`
					);
				}
				return previous[content]
					? `Approving makes this the ${def.noun}, in place of what it says now.`
					: `Approving makes this the ${def.noun}, which is empty now.`;
			}
			return previous.status
				? `This ${def.noun} is marked ${String(previous.status)}, so approving only adds the ` +
						`version to its timeline. What the ${def.noun} says stays as it is.`
				: `Approving adds the version to the timeline. What the ${def.noun} says stays as it is.`;
		},

		// What any `add_*` is, said for a version: where it needs approval, that same
		// approval does replace the text, so "does not replace anything" would be wrong.
		tierFor: () => ({ tier: 1, reason: 'A new version leaves the earlier ones as they are.' }),

		canRevert: (previous) => content in previous,

		// Only while the text still says this version. What was written over it since
		// is the applicant's, and an undo that took it away would lose it.
		revert: async (target, previous, actor) => {
			if (!(content in previous) || target.version === undefined) {
				throw new Error('This version never became the text, so there is nothing to undo.');
			}
			const row = await readOwnedText(kind, target.id, actor.profileId);
			if (row?.marks) {
				await unuseVersion(def.versions, target.id, target.version, def.noun);
				return;
			}
			const version = await readVersion(def.versions, target.id, target.version);
			if (!row || !version?.content || !sameText(version.content, row.committed ?? '')) {
				throw new Error(
					`Your ${def.noun} no longer says this version, so there is nothing to undo.`
				);
			}
			const before = previous[content];
			await restoreText(
				def,
				target.id,
				actor.profileId,
				previous,
				typeof before === 'string' && before ? before : null
			);
		},

		// Said instead of the generic "remove it again from their … page", because
		// that sentence is true of an add that landed and this one has not landed
		// on anything. An agent that reports a version as an updated letter has
		// told the applicant something false about their own application.
		appliedNote: (target, page) => {
			const where = `the timeline for "${target.label}"${page ? ` (${page.path})` : ''}`;
			const neverDelete =
				`And never tell them to delete another version: deleting one also deletes every ` +
				`version after it.`;
			return (target.marks ?? !!def.versions.marks) && !target.waiting
				? `The ${def.noun} was empty, so this is its draft now, in ${where}. It is not a ` +
						`finished ${def.noun}: the applicant reads it and marks a version final. Tell them ` +
						`it is there. ${neverDelete}`
				: `Nothing on the ${def.noun} has changed yet. This is a new version waiting in ` +
						`${where}, where the applicant compares it with what is there now and uses it or ` +
						`leaves it. Tell them it is waiting and what you changed — not that their ` +
						`${def.noun} has been updated. ${neverDelete}`;
		},

		/**
		 * The same fact, said to the applicant — and asked afresh, because it
		 * stops being true the moment they take the version.
		 *
		 * Compared rather than looked up, because nothing records that a version
		 * was accepted: committing one writes the text and leaves the trail
		 * alone. So this asks what the other four surfaces ask — is what this
		 * change proposed what the text says now — through the same `sameText`
		 * they use, which folds line endings. Without that folding a sheet saved
		 * with CRLF reads as a rewrite of itself; see same-text.ts, where that
		 * cost a "waiting version" that was the sheet's own words.
		 *
		 * The proposal is normalized the way `apply` normalized it on the way in,
		 * so a story's markdown is compared against a story's markdown rather
		 * than against five columns.
		 */
		applicantNote: async (target, page, actor, fields) => {
			const where = page ? ` on your ${page.name} page` : '';
			const row = await readOwnedText(kind, target.id, actor.profileId);

			if (!row) {
				return `That ${def.noun} has been deleted since, and this version with it.`;
			}

			const proposed = normalizeForKind(kind, String(fields[content] ?? '').trim());
			if (row.marks) {
				if (proposed && sameText(proposed, row.committed ?? '')) {
					return `Your ${def.noun} says this now. Your other versions are still in the timeline for "${target.label}"${where}.`;
				}
				const trail = await buildConversation(def.versions, target.id);
				const waiting = new Set(waitingVersions(markedEntries(trail)).map((v) => v.id));
				if (!trail.some((e) => waiting.has(e.versionId) && sameText(e.content, proposed))) {
					return `This version is in the timeline for "${target.label}"${where}. Another one is your ${def.noun} now.`;
				}
			}
			if (proposed && sameText(proposed, row.committed ?? '')) {
				return `Your ${def.noun} says this now — the version was taken from the timeline for "${target.label}"${where}.`;
			}

			return (
				`Your ${def.noun} still says what it said. A new version is waiting in the ` +
				`timeline for "${target.label}"${where}, where you can compare it with the ` +
				`current text and use it if you want it. Your other versions stay there too.`
			);
		}
	};
}

export const TEXT_CAPABILITIES: Record<TextCapability, CapabilityDef> = Object.fromEntries(
	TEXT_KIND_NAMES.map((kind) => [`add_${kind}_version`, capabilityFor(kind)])
) as Record<TextCapability, CapabilityDef>;
