/**
 * An entry's related links, changed by an agent: web pages about a role, a
 * role project or a side project that are not its own site (see
 * `profile/related-links.ts`).
 *
 * - `add_<entry>_related_link` puts one at the end of the entry's list, one
 *   verb per kind of entry, since the entry is what it names. Nothing is
 *   replaced, so it is Tier 1 like any add, and its undo removes the link.
 * - `edit_related_link` changes one link's address or note, named by the
 *   link's own id. Graded like any edit: writing over what is there waits
 *   for the applicant, filling an empty note does not.
 * - `delete_related_link` removes one. Always a request. Its undo puts the
 *   link back where it was, so it is not `irreversible`.
 *
 * The edit and the delete name the link rather than its entry, so that a
 * second request about another link on the same entry is not taken for a
 * revision of the first (`replacePending` matches on the target's id).
 *
 * Only over MCP, like the picture verbs (`project-image-capabilities.ts`): in
 * the app the links are a card on the entry's own page, and no chat page is
 * offered these verbs.
 */

import { readOwnedRow } from '#lib/server/profile/write.ts';
import { PROFILE_RESOURCES } from '#lib/server/profile/resources.ts';
import {
	LINK_SUBJECT_KINDS,
	addLink,
	deleteLink,
	linksFor,
	parseLinkInput,
	readOwnedLink,
	restoreLink,
	updateLink,
	type LinkSubjectKind,
	type RelatedLink
} from '#lib/server/profile/related-links.ts';
import { PROFILE_CAPABILITIES } from './profile-capabilities';
import type { CapabilityDef, CapabilityTarget, ProposedChange } from './capabilities';

export type RelatedLinkCapability =
	`add_${LinkSubjectKind}_related_link` | 'edit_related_link' | 'delete_related_link';

export const RELATED_LINK_ADD_NAMES = LINK_SUBJECT_KINDS.map(
	(kind) => `add_${kind}_related_link` as const
);

export const RELATED_LINK_CAPABILITY_NAMES: RelatedLinkCapability[] = [
	...RELATED_LINK_ADD_NAMES,
	'edit_related_link',
	'delete_related_link'
];

export function isRelatedLinkCapability(name: string): name is RelatedLinkCapability {
	return (RELATED_LINK_CAPABILITY_NAMES as string[]).includes(name);
}

/** The kind of entry an add verb names. */
export function kindForRelatedLinkAdd(
	name: (typeof RELATED_LINK_ADD_NAMES)[number]
): LinkSubjectKind {
	return name.slice('add_'.length, -'_related_link'.length) as LinkSubjectKind;
}

/** The verbs that wait for the applicant whatever the link holds. */
export function relatedLinkAlwaysAsks(name: string): boolean {
	return name === 'delete_related_link';
}

/** A link in a line, for a card. */
function shown(link: { url?: unknown; note?: unknown } | null | undefined): string {
	if (!link || typeof link.url !== 'string') return '—';
	return typeof link.note === 'string' && link.note ? `${link.url} (${link.note})` : link.url;
}

/** What `current` holds for the verbs that name a link. */
const URL = 'related_link.url';
const NOTE = 'related_link.note';

/** What the edit and the delete read: the link, and whose it is. */
async function linkCurrent(t: CapabilityTarget, actor: { profileId: number }) {
	const link = await readOwnedLink(actor.profileId, t.id);
	if (!link) return {};
	const owner = await readOwnedRow(link.kind, { profileId: actor.profileId }, link.subjectId);
	return {
		[URL]: link.url,
		[NOTE]: link.note,
		link,
		entry: owner ? PROFILE_RESOURCES[link.kind].rowLabel(owner) : null
	};
}

const linkBase = {
	// No page offers these; MCP names the link through `mcp/entities.ts`.
	resolve: async () => null,
	authorize: async (t: CapabilityTarget, actor: { profileId: number }) =>
		(await readOwnedLink(actor.profileId, t.id)) !== null,
	current: linkCurrent
};

const READ_IDS = `"link_id" is the link's id from read_profile_section, which lists each
entry's "related_links".`;

function addCapability(kind: LinkSubjectKind): CapabilityDef {
	const noun = PROFILE_RESOURCES[kind].label;
	const editor = PROFILE_CAPABILITIES[`edit_${kind}`];
	// Prefixed with the kind, as every profile field is: one name over three
	// kinds of entry would let a value meant for one land on another.
	const LINK_URL = `${kind}.link_url`;
	const LINK_NOTE = `${kind}.link_note`;

	return {
		title: `Add a related link to this ${noun}`,
		fields: { [LINK_URL]: 'url', [LINK_NOTE]: 'string' },
		requiredFields: [LINK_URL],
		resolve: async () => null,
		authorize: editor.authorize,
		current: async (t) => ({ links: await linksFor(kind, t.id) }),

		contract: `Add a web page about this ${noun} that is not its own site: an article about
it, the client or company behind it, a tool or product it was built with, a
talk. Its own site belongs in the entry's own URL field, not here. The links
are read with the entry wherever its stories are written, so the note matters:
say in a few words what the page is and how it relates ("the agency that built
the app", "press coverage of the launch").

"${LINK_URL}" is the address; a bare host gets https://. "${LINK_NOTE}" is
optional, at most 500 characters. It goes at the end of the entry's list.`,

		validate: (fields, current) => {
			const parsed = parseLinkInput({ url: fields[LINK_URL], note: fields[LINK_NOTE] });
			if (!parsed.ok) return { ok: false, error: parsed.error };
			const links = (current.links ?? []) as RelatedLink[];
			if (links.some((link) => link.url === parsed.url)) {
				return {
					ok: false,
					error: `This ${noun} already has that link. Use edit_related_link to change its note.`
				};
			}
			return { ok: true };
		},

		beforeImage: async (t, _current, _actor, fields) => ({
			entry: t.label,
			adding: { url: fields[LINK_URL], note: fields[LINK_NOTE] ?? null }
		}),
		guardedKeys: [],

		describeChanges: (_fields, previous): ProposedChange[] => [
			{
				field: LINK_URL,
				label: 'Related link',
				from: '—',
				to: shown(previous.adding as { url?: unknown; note?: unknown })
			}
		],

		apply: async (t, fields, _current, actor) => {
			const parsed = parseLinkInput({ url: fields[LINK_URL], note: fields[LINK_NOTE] });
			if (!parsed.ok) throw new Error(parsed.error);
			const link = await addLink(actor.profileId, kind, t.id, parsed);
			// The link it made, so the history names it and its undo removes it.
			return { id: link.id, label: link.url, ...(t.path ? { path: t.path } : {}) };
		},

		// The logged target is the link this made, which `authorize` (written for
		// the entry) does not answer for.
		authorizeRevert: linkBase.authorize,

		revert: async (t, _previous, actor) => {
			const link = await readOwnedLink(actor.profileId, t.id);
			if (!link) throw new Error('That link is no longer there.');
			await deleteLink(link.kind, link.subjectId, link.id);
		}
	};
}

const editLink: CapabilityDef = {
	...linkBase,
	title: 'Change a related link',
	fields: { [URL]: 'url', [NOTE]: 'string' },

	contract: `Change the address or the note of one of an entry's related links. Send only
what changes. ${READ_IDS}

Changing the address, or a note they wrote, waits for their approval; adding a
note where there is none applies at once. To take a link off, use
delete_related_link.`,

	validate: (fields, current) => {
		if (!current.link) return { ok: false, error: 'That link is no longer there.' };
		if (URL in fields && fields[URL] === null) {
			return {
				ok: false,
				error: 'A link needs its address. To take it off, use delete_related_link.'
			};
		}
		const parsed = parseLinkInput({
			url: URL in fields ? fields[URL] : current[URL],
			note: NOTE in fields ? fields[NOTE] : current[NOTE]
		});
		return parsed.ok ? { ok: true } : { ok: false, error: parsed.error };
	},

	beforeImage: async (_t, current) => ({
		[URL]: current[URL] ?? null,
		[NOTE]: current[NOTE] ?? null,
		entry: current.entry ?? null
	}),
	guardedKeys: [URL, NOTE],

	describeChanges: (fields, previous): ProposedChange[] => {
		const before = { url: previous[URL], note: previous[NOTE] };
		const after = {
			url: URL in fields ? fields[URL] : before.url,
			note: NOTE in fields ? fields[NOTE] : before.note
		};
		return [
			{
				field: URL,
				label: previous.entry ? `Related link on ${String(previous.entry)}` : 'Related link',
				from: shown(before),
				to: shown(after)
			}
		];
	},

	apply: async (t, fields, current) => {
		const link = current.link as { kind: LinkSubjectKind; subjectId: number } | undefined;
		if (!link) throw new Error('That link is no longer there.');
		const parsed = parseLinkInput({
			url: URL in fields ? fields[URL] : current[URL],
			note: NOTE in fields ? fields[NOTE] : current[NOTE]
		});
		if (!parsed.ok) throw new Error(parsed.error);
		await updateLink(link.kind, link.subjectId, t.id, parsed);
	},

	revert: async (t, previous, actor) => {
		const link = await readOwnedLink(actor.profileId, t.id);
		if (!link) throw new Error('That link is no longer there.');
		await updateLink(link.kind, link.subjectId, link.id, {
			url: typeof previous[URL] === 'string' ? previous[URL] : link.url,
			note: typeof previous[NOTE] === 'string' ? previous[NOTE] : null
		});
	}
};

const removeLink: CapabilityDef = {
	...linkBase,
	title: 'Remove a related link',
	fields: {},
	noFieldsNeeded: true,
	tierFor: () => ({
		tier: 2,
		reason: 'Removing a link takes it off the entry and out of what its stories are written from.'
	}),

	contract: `Take one related link off its entry. ${READ_IDS} It always waits for their
approval, and they can undo it afterwards.`,

	validate: (_fields, current) =>
		current.link ? { ok: true } : { ok: false, error: 'That link is no longer there.' },

	beforeImage: async (_t, current) => {
		const link = current.link as
			| { url: string; note: string | null; sort: number; kind: LinkSubjectKind; subjectId: number }
			| undefined;
		return {
			removed: link
				? {
						url: link.url,
						note: link.note,
						sort: link.sort,
						kind: link.kind,
						subject_id: link.subjectId
					}
				: null,
			entry: current.entry ?? null
		};
	},
	guardedKeys: [],

	describeChanges: (_fields, previous): ProposedChange[] => [
		{
			field: URL,
			label: previous.entry ? `Related link on ${String(previous.entry)}` : 'Related link',
			from: shown(previous.removed as { url?: unknown; note?: unknown } | null),
			to: '—'
		}
	],

	apply: async (t, _fields, current) => {
		const link = current.link as { kind: LinkSubjectKind; subjectId: number } | undefined;
		if (!link) throw new Error('That link is no longer there.');
		await deleteLink(link.kind, link.subjectId, t.id);
	},

	// The link is gone, so `authorize` cannot answer; `revert` checks that the
	// entry it goes back on is still theirs.
	authorizeRevert: async () => true,

	revert: async (_t, previous, actor) => {
		const removed = previous.removed as {
			url: string;
			note: string | null;
			sort: number;
			kind: LinkSubjectKind;
			subject_id: number;
		} | null;
		if (!removed) throw new Error('Which link was removed was not recorded.');
		const owner = await readOwnedRow(
			removed.kind,
			{ profileId: actor.profileId },
			removed.subject_id
		);
		if (!owner) throw new Error('The entry that link was on is gone.');
		await restoreLink(actor.profileId, removed.kind, removed.subject_id, removed);
	}
};

export const RELATED_LINK_CAPABILITIES = {
	...Object.fromEntries(
		LINK_SUBJECT_KINDS.map((kind) => [`add_${kind}_related_link`, addCapability(kind)])
	),
	edit_related_link: editLink,
	delete_related_link: removeLink
} as Record<RelatedLinkCapability, CapabilityDef>;
