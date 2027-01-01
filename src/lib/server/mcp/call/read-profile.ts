/**
 * Reading the profile: its sections, its pictures and its media.
 */
import { CAPABILITIES, type CapabilityActor } from '#lib/server/ai-chat/capabilities.ts';
import { profileEditCounts } from '#lib/server/ai-chat/profile-edit-manifest.ts';
import {
	DIRECTIVE_TOPIC_NAMES,
	DIRECTIVE_TOPICS,
	type Directive,
	loadDirectives,
	topicLabel
} from '#lib/server/ai-chat/directives.ts';
import {
	assistantFields,
	isHideable,
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { isHiddenFromDocuments, versionsOf } from '#lib/profile-visibility.ts';
import { readOwnedRows } from '#lib/server/profile/write.ts';
import {
	LANGUAGES_KEY,
	languageList,
	languagesOf,
	readTranslations,
	translatableColumns,
	translatedLocales,
	translationField
} from '#lib/server/profile/section-translations.ts';
import { PROFILE_TEXTS_PAGE, PROFILE_ROW } from '#lib/server/profile/basic-info.ts';
import { sectionFor, MCP_CAPABILITIES } from '../tools';
import { namingFolded } from '../folded';
import { GENERIC_TOOL_NAMES, genericSections } from '../generic';
import { sectionGuide } from '../section-guide';
import { listMediaItems } from '#lib/server/media/items.ts';
import { mediaUsage, usesByItem } from '#lib/server/media/usage.ts';
import { galleryPictures, projectLogo } from '#lib/server/media/gallery.ts';
import { renditionUrl } from '#lib/media-library.ts';
import { PROJECT_IMAGE_SECTIONS } from '#lib/server/ai-chat/project-image-capabilities.ts';
import { linksFor, parseLinkSubjectKind } from '#lib/server/profile/related-links.ts';
import { type ReadActor, type ToolResult, ok, type Args, fail, absoluteUrl } from './result';

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

/**
 * The standing directives, for the tool every agent is told to call first.
 *
 * An outside agent has no system prompt of ours and no page: it starts every
 * session knowing nothing about how the applicant wants to be represented, and
 * this is the one call it reliably makes. So the directives ride here.
 *
 * As data, not as the chat's block (see the load / format / text split in
 * generation-context.ts). That text is written to our own assistant — "follow
 * these without being reminded", "keep the CV out of it" — and shipped to
 * someone else's model it would be orders injected into their agent. What goes
 * out is what the applicant said and when, plus the plain facts an agent needs
 * to read it right: that the list is the whole list, and which topics are empty.
 *
 * A failed read is said to be one. For a data caller "none" and "could not
 * read" are different answers, and conflating them is how an agent would come
 * to write the very thing a directive forbids.
 */
async function directivesForAgents(
	profileId: number
): Promise<{ text: string; data: Record<string, unknown>[] | null }> {
	let live: Directive[];
	try {
		live = await loadDirectives(profileId);
	} catch (e) {
		console.error('[mcp] could not read the standing directives', e);
		return {
			text:
				'Their standing directives could not be read just now. They may have some: ' +
				'do not assume there are none.',
			data: null
		};
	}

	if (live.length === 0) {
		return {
			text: 'Standing directives: none recorded. The applicant has not stated any.',
			data: []
		};
	}

	const held = new Set(live.map((d) => d.topic));
	const silent = DIRECTIVE_TOPIC_NAMES.filter((topic) => !held.has(topic)).map((topic) =>
		DIRECTIVE_TOPICS[topic].label.toLowerCase()
	);
	const lines = live.map(
		(d) =>
			`- ${topicLabel(d.topic)}: ${d.statement} (stated ${d.statedAt.toISOString().slice(0, 10)})`
	);

	return {
		text:
			`Standing directives — every one the applicant has recorded, in their words, for ` +
			`anything written or proposed for them:\n${lines.join('\n')}` +
			(silent.length > 0 ? `\nNothing recorded on: ${silent.join(', ')}.` : '') +
			`\nThe app calls these their AI Instructions. Changing one is edit_directives, which the applicant approves.`,
		data: live.map((d) => ({
			topic: d.topic,
			label: topicLabel(d.topic),
			statement: d.statement,
			stated_at: d.statedAt.toISOString()
		}))
	};
}

export async function listProfileSections(key: ReadActor): Promise<ToolResult> {
	const generic = key.listing === 'generic';
	const [counts, directives] = await Promise.all([
		profileEditCounts(key.profileId),
		directivesForAgents(key.profileId)
	]);
	const sections = [
		// The profile row's own texts, first because they head every CV. Always one
		// entry: the row exists for as long as the profile does.
		{
			section: PROFILE_ROW,
			entries: 1,
			page: PROFILE_TEXTS_PAGE.name,
			...(generic ? {} : { tools: ['edit_profile'] })
		},
		...counts.map(({ name, rows }) => {
			const resource = PROFILE_RESOURCES[name];
			return {
				section: name,
				entries: rows,
				page: resource.page.name,
				// The generic verbs are the same for every section but three, so they
				// are said once below and a section says only whether it takes those
				// three. Repeated per section they were most of this result.
				...(generic
					? { hideable: isHideable(name) }
					: { tools: MCP_CAPABILITIES.filter((c) => sectionFor(c) === name) })
			};
		})
	];

	// Which verbs take which sections, for a key that can call one.
	const everySection = GENERIC_TOOL_NAMES.filter(
		(tool) => genericSections(tool, MCP_CAPABILITIES).length === PROFILE_RESOURCE_NAMES.length
	);
	const tools =
		generic && key.scope !== 'read'
			? {
					tools: {
						profile: ['edit_profile'],
						every_section: everySection,
						hideable_sections: GENERIC_TOOL_NAMES.filter((tool) => !everySection.includes(tool))
					}
				}
			: {};

	const lines = sections.map((s) =>
		s.section === PROFILE_ROW
			? `- ${s.section} (${s.page}): their title, subtitle, headline, summary, About Me and Looking For`
			: `- ${s.section} (${s.page}): ${s.entries} ${s.entries === 1 ? 'entry' : 'entries'}`
	);

	// The profile is what this tool is about, but it is also the tool an agent is
	// told to call first — so it is the one place that can say the other half of
	// the data exists. A tool list says the same thing and is read less carefully.
	return ok(
		`Profile ${key.profileId}, reachable with this key (writes: ${key.scope}, ` +
			`reads: ${key.readScope}).\n\n` +
			`${lines.join('\n')}\n\n` +
			`Their jobs and applications are separate: list_jobs and list_applications, ` +
			`same profile_id.\n\n` +
			directives.text,
		{
			profile_id: key.profileId,
			scope: key.scope,
			read_scope: key.readScope,
			sections,
			...tools,
			// null when they could not be read, which is not the same as [].
			directives: directives.data
		}
	);
}

/**
 * The profile row's own texts, in the shape a section comes back in: one entry,
 * each column followed by its translations — the values `edit_profile` diffs
 * against, read through it so the two cannot disagree.
 *
 * The values go in the text as well as the payload, where a section's text lists
 * only labels. A section's rows are in the chat's profile block already; these
 * texts are the subject when they are asked for, and the chat reads the text
 * alone.
 */
async function readProfileRow(key: ReadActor): Promise<ToolResult> {
	const actor: CapabilityActor = { profileId: key.profileId, isStaff: false };
	const current = await CAPABILITIES.edit_profile.current(
		{ id: key.profileId, label: PROFILE_TEXTS_PAGE.name },
		actor
	);
	const languages = languagesOf(current);
	const fields = Object.fromEntries(
		Object.entries(current).filter(([field]) => field !== LANGUAGES_KEY)
	);

	const lines = Object.entries(fields).map(([field, value]) =>
		value === null || value === '' ? `- ${field}: (not set)` : `- ${field}: ${String(value)}`
	);
	const translated =
		languages.length > 0
			? `\n\nA field ending in ${languages.map((locale) => `".${locale}"`).join(' or ')} is ` +
				`what their ${languageList(languages)} CV prints in place of the English field ` +
				`before it. edit_profile writes it too, and it goes stale whenever the English ` +
				`changes without it.`
			: '';

	return ok(
		`Their profile's own texts, from their ${PROFILE_TEXTS_PAGE.name} page ` +
			`(${PROFILE_TEXTS_PAGE.path}). One entry with no id: edit_profile changes it.\n\n` +
			lines.join('\n') +
			translated,
		{
			section: PROFILE_ROW,
			hideable: false,
			entries: [{ label: PROFILE_TEXTS_PAGE.name, fields }]
		}
	);
}

/** A project's pictures in a line, for the text of read_profile_section. */
function picturesLine(entry: Record<string, unknown>): string {
	const screenshots = entry.screenshots as { name: string }[] | undefined;
	if (!screenshots) return '';
	const logo = entry.logo as { name: string } | null;
	const shots =
		screenshots.length === 0
			? 'no screenshots'
			: `${screenshots.length} ${screenshots.length === 1 ? 'screenshot' : 'screenshots'}, ` +
				`cover "${screenshots[0].name}"`;
	return ` — ${shots}${logo ? `, logo "${logo.name}"` : ''}`;
}

/** An entry's related links, a line each under it, for the text of read_profile_section. */
function linksLines(entry: Record<string, unknown>): string {
	const links = entry.related_links as { link_id: number; url: string; note: string | null }[];
	if (!links) return '';
	return links
		.map((link) => `\n  - link [${link.link_id}] ${link.url}${link.note ? ` (${link.note})` : ''}`)
		.join('');
}

function linksNote(section: string): string {
	return (
		`\n\nEach entry's "related_links" are pages about it that are not its own site, ` +
		`each with a note saying what it is. add_${section}_related_link adds one; ` +
		`its "link_id" is how edit_related_link and delete_related_link name it.`
	);
}

const PICTURES_NOTE =
	`\n\nEach project's "screenshots" are in order, and the first is its cover; ` +
	`"logo" is null for most. Their "image_id" is what remove_<project>_screenshot ` +
	`and reorder_<project>_screenshots take, and "url" shows the picture.`;

export async function readProfileSection(args: Args, key: ReadActor): Promise<ToolResult> {
	// The tools a note points at, by the names the generic list gives them.
	const named = (text: string) => (key.listing === 'generic' ? namingFolded(text) : text);
	const section = args.section;
	if (section === PROFILE_ROW) return readProfileRow(key);
	if (typeof section !== 'string' || !(section in PROFILE_RESOURCES)) {
		return fail(`Unknown section "${String(section)}".`);
	}

	const name = section as ProfileResourceName;
	const resource = PROFILE_RESOURCES[name];
	const fields = assistantFields(resource);
	const rows = await readOwnedRows(name, { profileId: key.profileId });
	const hideable = isHideable(name);

	// Each translatable column's versions in the profile's other languages, named
	// as the edit tools take them and listed right after the English they
	// translate — null where one has not been written. Nothing is read for a
	// section with nothing to translate, or a profile that never has.
	const translatable = translatableColumns(name);
	const languages = translatable.length > 0 ? await translatedLocales(key.profileId) : [];
	const translations = await readTranslations(
		key.profileId,
		name,
		rows.map((row) => row.id),
		languages
	);

	const entries = rows.map((row) => {
		const held = translations.get(row.id) ?? {};
		const entry: Record<string, unknown> = {
			entry_id: row.id,
			label: resource.rowLabel(row),
			fields: Object.fromEntries(
				Object.keys(fields).flatMap((column) => [
					[`${name}.${column}`, row[column] ?? null],
					...(translatable.includes(column)
						? languages.map((locale) => {
								const field = translationField(name, column, locale);
								return [field, held[field] ?? null];
							})
						: [])
				])
			)
		};

		// Visibility is not an edit field — `tags` is `notForAssistant` there,
		// because `edit_*` would write any string, and a wrong one is silent. It
		// has a verb of its own, `tag_*`, which takes only the tags the entry's
		// page offers and replaces the list whole, so the list is returned as it
		// is. The two terms beside it answer the commonest question without
		// reading tags at all: does this print, and where else.
		if (hideable) {
			const tags = (row.tags ?? null) as string[] | null;
			entry.hidden = isHiddenFromDocuments(tags);
			entry.versions = versionsOf(tags);
			entry.tags = tags ?? [];
		}

		return entry;
	});

	// A project's pictures are not fields: they have verbs of their own
	// (project-image-capabilities.ts), and those name them by these ids.
	const pictured = (PROJECT_IMAGE_SECTIONS as readonly string[]).includes(name)
		? (name as (typeof PROJECT_IMAGE_SECTIONS)[number])
		: null;
	if (pictured) {
		await Promise.all(
			entries.map(async (entry) => {
				Object.assign(entry, await projectPictures(pictured, Number(entry.entry_id)));
			})
		);
	}

	// So are an entry's related links (related-link-capabilities.ts), which the
	// edit and delete verbs name by these ids.
	const linked = parseLinkSubjectKind(name);
	if (linked) {
		await Promise.all(
			entries.map(async (entry) => {
				const links = await linksFor(linked, Number(entry.entry_id));
				entry.related_links = links.map((link) => ({
					link_id: link.id,
					url: link.url,
					note: link.note
				}));
			})
		);
	}

	// How the section is changed, for a reader whose verbs take any section and
	// so cannot say it in a schema. Read with the section's own languages, which
	// a section with nothing to translate did not ask for above.
	const guide =
		key.listing === 'generic' && key.scope !== 'read'
			? await sectionGuide(name, { profileId: key.profileId }, languages, MCP_CAPABILITIES)
			: null;
	// In both halves of the result: a client shows a model the text or the
	// structured half, and this has to reach it either way.
	const changing = guide ? { changing: guide } : {};
	const guideText = guide ? `\n\n${guide}` : '';

	if (entries.length === 0) {
		const add =
			key.listing === 'generic'
				? key.scope === 'read'
					? ''
					: ` add_entry with section "${name}" creates one.`
				: ` Use add_${name} to create one.`;
		return ok(`No ${resource.page.name.toLowerCase()} yet.${add}${guideText}`, {
			section: name,
			hideable,
			entries,
			...changing
		});
	}

	const hiddenCount = entries.filter((e) => e.hidden === true).length;

	// Said in the text as well as the payload: an agent that skims the summary
	// and reads `fields` for the one row it came for would otherwise act on a
	// hidden entry as though it prints.
	const note = hideable
		? hiddenCount > 0
			? `\n\n${hiddenCount} of these ${hiddenCount === 1 ? 'is' : 'are'} hidden — off every ` +
				`CV and export, still counted for job matching. Do not propose hiding those again.`
			: ''
		: `\n\nNothing filters this section on a document, so every entry here prints and ` +
			`none of them can be hidden — by you or from the profile page.`;

	// Said once here, where the fields are first seen, rather than left for an
	// agent to infer from a suffix.
	const translated =
		languages.length > 0
			? `\n\nA field ending in ${languages.map((locale) => `".${locale}"`).join(' or ')} is ` +
				`what their ${languageList(languages)} CV prints in place of the English field ` +
				`before it. The same edit and add tools write it, and it goes stale whenever the ` +
				`English changes without it.`
			: '';

	return ok(
		`${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} in ${name}:\n\n` +
			entries
				.map((e) => {
					const tags =
						Array.isArray(e.tags) && e.tags.length > 0 ? ` (tags: ${e.tags.join(', ')})` : '';
					return (
						`- [${e.entry_id}] ${e.label}${e.hidden === true ? ' — hidden' : ''}${tags}` +
						picturesLine(e) +
						linksLines(e)
					);
				})
				.join('\n') +
			named((pictured ? PICTURES_NOTE : '') + (linked ? linksNote(name) : '')) +
			note +
			translated +
			guideText,
		{ section: name, hideable, entries, ...changing }
	);
}

export async function listMedia(key: ReadActor): Promise<ToolResult> {
	const [items, uses] = await Promise.all([
		listMediaItems(key.profileId),
		mediaUsage(key.profileId)
	]);
	if (items.length === 0) {
		const empty = `Their media library is empty. request_image_upload puts a picture into it.`;
		return ok(key.listing === 'generic' ? namingFolded(empty) : empty, { media: [] });
	}

	const byItem = usesByItem(uses);
	const media = items.map((item) => ({
		media_id: item.id,
		name: item.label?.trim() || `Image ${item.id}`,
		kind: item.kind,
		width: item.width,
		height: item.height,
		used_on: (byItem.get(item.id) ?? []).map((use) => use.label)
	}));

	return ok(
		`${media.length} ${media.length === 1 ? 'picture' : 'pictures'} in their media library:\n\n` +
			media
				.map(
					(m) =>
						`- [${m.media_id}] ${m.name} (${m.kind}, ${m.width}×${m.height})` +
						(m.used_on.length > 0 ? ` — ${m.used_on.join('; ')}` : ' — not used')
				)
				.join('\n'),
		{ media }
	);
}

/**
 * A project's screenshots and logo, as read_profile_section returns them. The
 * image ids are what the remove and reorder verbs take; the media ids say
 * which library picture each one is.
 */
async function projectPictures(section: 'side_project' | 'work_experience_project', id: number) {
	const [pictures, logo] = await Promise.all([
		galleryPictures(section, id),
		projectLogo(section, id)
	]);
	const view = (p: (typeof pictures)[number]) => ({
		image_id: p.renditionId,
		media_id: p.itemId,
		name: p.name,
		width: p.width,
		height: p.height,
		url: absoluteUrl(renditionUrl(p.renditionId)!)
	});
	return { screenshots: pictures.map(view), logo: logo ? view(logo) : null };
}
