/**
 * Tests for the tool list — the part of this server an agent reads before it
 * does anything, and the part no runtime check can correct.
 *
 * A wrong schema here is not a failed call. It is an agent that never makes the
 * call, or makes it with the wrong argument name and is told "no recognised
 * fields" by a server that could have said so in the schema.
 */
import { describe, expect, it, vi } from 'vitest';
import { APP_AREAS } from '#lib/server/ai-chat/ability-manifest.ts';
import { parseTranslationField } from '#lib/server/profile/section-translations.ts';

// A profile, for the tests that pass one: no parent groups to list, and Dutch
// as the one language it writes in besides English.
vi.mock('#lib/server/profile/write.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/write.ts')>()),
	parentNames: () => Promise.resolve([])
}));
vi.mock('#lib/server/profile/section-translations.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/section-translations.ts')>()),
	translatedLocales: () => Promise.resolve(['nl'])
}));
// And two library versions, which is what a tag may name besides the documents.
vi.mock('#lib/server/ai-chat/tag-capabilities.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/ai-chat/tag-capabilities.ts')>()),
	libraryVersions: () => Promise.resolve(['acme', 'fullstack-django'])
}));
import { CAPABILITIES, type Capability } from '#lib/server/ai-chat/capabilities.ts';
import { ENTITY_CAPABILITY_NAMES, targetingFor } from '../entities';
import {
	TEXT_CREATE_CAPABILITY_NAMES,
	kindForTextCreateCapability,
	textCreateOwner
} from '#lib/server/ai-chat/text-create-capabilities.ts';
import {
	DOCUMENT_TOOLS,
	instructionsFor,
	isReadTool,
	MCP_CAPABILITIES,
	listPageFor,
	pageFor,
	READ_TOOLS,
	sectionFor,
	toolsFor,
	UPLOAD_TOOL,
	writeToolsFor
} from '../tools';
import {
	DELETE_ONLY_WHEN_ASKED,
	FIELDS_REPLACED_OUTRIGHT,
	REORDER_ONLY_WHEN_ASKED,
	REPEATED_CONTRACT_TEXT,
	TAG_MEANINGS
} from '#lib/server/ai-chat/contract-rules.ts';
import { FOLDED_TOOL_NAMES, foldedToolFor } from '../folded';
import { GENERIC_TOOL_NAMES, genericToolFor } from '../generic';
import { UPLOAD_KINDS } from '../upload-kinds';

// One tool per capability: the list a client gets with `?tools=per-section`,
// and the shape every capability is still called in. The list the server
// serves by default folds the section verbs into seven and has its own tests
// at the end of this file.
const write = await toolsFor('write', 'documents', undefined, 'per_section');
const byName = new Map(write.map((tool) => [tool.name, tool]));

describe('what is exposed', () => {
	it('offers every capability in the registry', () => {
		// The claim this file exists to keep honest: for one release the five job
		// and application verbs were in the registry and not on this server, and
		// nothing failed when they were left out.
		expect(new Set(MCP_CAPABILITIES)).toEqual(new Set(Object.keys(CAPABILITIES)));
	});

	it('gives a read key the reads and nothing else', async () => {
		const read = await toolsFor('read');
		expect(read.map((tool) => tool.name)).toEqual([...READ_TOOLS]);
		expect(read.every((tool) => isReadTool(tool.name))).toBe(true);
	});

	it('names every tool once', () => {
		expect(byName.size).toBe(write.length);
	});

	it('lets no tool accept an argument it does not declare', () => {
		// A client that invents an argument gets an error rather than having it
		// dropped — the difference between an agent that corrects itself and one
		// that reports success having written nothing.
		expect(write.every((tool) => tool.inputSchema.additionalProperties === false)).toBe(true);
	});
});

describe('the upload door', () => {
	it('is offered to a key that can write, and to no read key', async () => {
		expect(byName.get(UPLOAD_TOOL)).toBeDefined();

		const read = await toolsFor('read');
		expect(read.map((tool) => tool.name)).not.toContain(UPLOAD_TOOL);
	});

	it('is not a capability, and takes no rationale', () => {
		// It writes nothing itself — the bytes are written by /api/mcp/upload — so
		// there is no row to diff and nothing for a tier to grade.
		expect(MCP_CAPABILITIES).not.toContain(UPLOAD_TOOL);
		expect(byName.get(UPLOAD_TOOL)!.inputSchema.required).toEqual([
			'profile_id',
			'application_id',
			'entry_id',
			'filename'
		]);
	});

	it('tells the agent not to send the file through itself', () => {
		// The failure this description exists to prevent: an agent base64ing a
		// 3MB scan into a tool argument and blowing its own context.
		const description = byName.get(UPLOAD_TOOL)!.description;
		expect(description).toContain('never pass through you');
		expect(description).toContain('PUT');
	});
});

describe('how a write names its row', () => {
	it('gives a job or an application capability its own id argument', () => {
		for (const capability of ENTITY_CAPABILITY_NAMES) {
			const tool = byName.get(capability);
			const targeting = targetingFor(capability)!;

			expect(tool, `${capability} is not exposed`).toBeDefined();
			expect(tool!.inputSchema.required).toContain(targeting.arg);
			// Never the profile-section spelling for a job or an application:
			// `entry_id` on add_activity_record would read as the entry being added
			// rather than the application it is filed under, which is the one thing
			// about that tool worth getting right. A project's picture verbs name a
			// profile row, so they spell it the way every profile row is spelled.
			if (targeting.arg !== 'entry_id') {
				expect(tool!.inputSchema.required).not.toContain('entry_id');
			}
		}
	});

	it('makes a hide and a show name the entry, and say they need approving', () => {
		// Neither carries a field, so the entry is the whole call; and both are
		// Tier 2 whatever the row holds, which is the one tier a title can promise
		// before anyone has said which row.
		for (const capability of ['hide_skill', 'show_skill']) {
			const tool = byName.get(capability);
			expect(tool, capability).toBeDefined();
			expect(tool!.inputSchema.required).toEqual(['profile_id', 'entry_id', 'rationale']);
			expect(tool!.annotations.title, capability).toContain('needs your approval');
		}
	});

	it('makes a delete name the entry, carry nothing else, and say it needs approving', () => {
		// Every section has one, a language included, which has no hide.
		for (const capability of ['delete_work_experience_project', 'delete_language']) {
			const tool = byName.get(capability);
			expect(tool, capability).toBeDefined();
			expect(tool!.inputSchema.required).toEqual(['profile_id', 'entry_id', 'rationale']);
			expect(Object.keys(tool!.inputSchema.properties ?? {})).toEqual([
				'profile_id',
				'entry_id',
				'rationale'
			]);
			expect(tool!.annotations.title, capability).toContain('needs your approval');
			expect(tool!.annotations.destructiveHint, capability).toBe(true);
		}
	});

	it('tells an agent a delete cannot be undone, and points it at the hide where there is one', () => {
		const project = byName.get('delete_work_experience_project')!.description;
		expect(project).toContain('cannot be undone');
		expect(project).toContain('files attached to it');
		expect(project).toContain('hide_work_experience_project');

		const language = byName.get('delete_language')!.description;
		expect(language).toContain('no hide');

		const skill = byName.get('delete_skill')!.description;
		expect(skill).toContain('hide_skill');
	});

	it('makes a reorder name no entry, only the order, and say it needs approving', () => {
		// The section is the target, so there is no row to name; the order is the
		// whole call, as ids.
		const tool = byName.get('reorder_skill');
		expect(tool).toBeDefined();
		expect(tool!.inputSchema.required).toEqual(['profile_id', 'skill.order', 'rationale']);
		expect(tool!.inputSchema.properties?.['skill.order']).toEqual({
			type: 'array',
			items: { type: 'integer' }
		});
		expect(tool!.annotations.title).toContain('needs your approval');
	});

	it('lets every field a tool does not require be sent as null, which clears it', () => {
		// A schema that allowed only a string left a client nothing to send for
		// "clear this" but the text "null", and that was stored as a link.
		const tool = byName.get('edit_side_project')!;
		const props = tool.inputSchema.properties as Record<string, { type: unknown }>;
		expect(props['side_project.url']).toEqual({
			type: ['string', 'null'],
			description: 'An http(s) address'
		});
		expect(props['side_project.stars'].type).toEqual(['integer', 'null']);
		expect(props['side_project.start_date'].type).toEqual(['string', 'null']);
		// The fields that are the call itself are not clearable.
		expect(props.entry_id.type).toBe('integer');
		expect(props.rationale.type).toBe('string');
	});

	it('makes a tag change name the entry and its whole new list, and say it needs approving', () => {
		const tool = byName.get('tag_work_experience_achievement');
		expect(tool).toBeDefined();
		expect(tool!.inputSchema.required).toEqual([
			'profile_id',
			'entry_id',
			'work_experience_achievement.tags',
			'rationale'
		]);
		expect(tool!.inputSchema.properties?.['work_experience_achievement.tags']).toEqual({
			type: 'array',
			items: { type: 'string' }
		});
		expect(tool!.annotations.title).toContain('needs your approval');
	});

	it('lists the versions a tag may name, and points the edit tools at the tag tool', async () => {
		// The page offers these as chips; a tool description is the only place an
		// agent can read them before it is refused for naming one wrong.
		const tools = await toolsFor('write', 'documents', { profileId: 12 }, 'per_section');
		const find = (name: string) => tools.find((tool) => tool.name === name)!;
		expect(find('tag_skill').description).toContain('  - acme');
		expect(find('tag_skill').description).toContain('  - fullstack-django');
		expect(find('edit_work_experience_achievement').description).toContain(
			'tag_work_experience_achievement'
		);
		// A section with no tags has no tag tool to point at.
		expect(find('edit_language').description).not.toContain('tag_');
	});

	it('still makes an add to an application name the application', () => {
		// Every other add takes no id at all, because the key says which profile.
		// An application is not implied by anything.
		expect(byName.get('add_activity_record')!.inputSchema.required).toContain('application_id');
		expect(byName.get('add_language')!.inputSchema.required).not.toContain('entry_id');
	});

	it('makes the one that CREATES an application name nothing at all', () => {
		// The third shape on this server: not an entity capability, because there
		// is no row to name, and not a generated profile one either. The key says
		// which profile, and everything else is a field.
		const required = byName.get('add_application')!.inputSchema.required ?? [];
		expect(required).not.toContain('application_id');
		expect(required).not.toContain('entry_id');
		expect(required).toEqual(['profile_id', 'rationale']);
	});

	it('tells the create capability where to read what it might duplicate', () => {
		// Its contract says to check what exists; the chat shows that list under
		// the block, and a tool description has no "below" to show it in.
		expect(byName.get('add_application')!.description).toContain('call list_applications');
	});

	it('sends a wrongly-created application to the list it lives on', () => {
		// Without this the applied-result carries no "remove it again from…" line,
		// because an add has no undo and `sectionFor` has no section to slice.
		expect(pageFor('add_application')).toEqual({ name: 'Applications', path: '/applications' });
	});

	it('makes the ones that START a profile-owned text name nothing either', () => {
		// Same third shape as add_application: no row to name, and the key says
		// which profile. A required id here would be an id of the thing being
		// created, which does not exist yet.
		for (const capability of TEXT_CREATE_CAPABILITY_NAMES) {
			const kind = kindForTextCreateCapability(capability);
			if (textCreateOwner(kind) !== 'profile') continue;

			const required = byName.get(capability)!.inputSchema.required ?? [];
			// The title IS required, unlike add_application, which takes either a
			// company or a role and decides between them in validate. A titleless
			// text is a blank line on the list it lives on.
			expect(required, capability).toEqual(['profile_id', `${kind}_title`, 'rationale']);
			expect(required, capability).not.toContain('entry_id');
			expect(required, capability).not.toContain('text_id');
			expect(required, capability).not.toContain('application_id');
		}
	});

	it('makes the one that starts a text UNDER an application name that application', () => {
		// The exception to the shape above, and the same one add_activity_record
		// is: a letter hangs off an application, so the key does not imply which
		// row it belongs to. `text_id` would be the id of the letter being made,
		// which does not exist yet.
		const required = byName.get('add_letter')!.inputSchema.required ?? [];
		expect(required).toEqual(['profile_id', 'application_id', 'letter_type', 'rationale']);
		expect(required).not.toContain('text_id');
	});

	it('sends a wrongly-started text to the page it lives on', () => {
		// Without this the applied-result carries no "remove it again from…" line,
		// and `sectionFor` has no section to slice: "cheat_sheet" is not a profile
		// resource, so the generic path answers null. A letter's answer comes from
		// its targeting instead, which knows the application it was made under.
		const PROFILE_PAGES: Record<string, { name: string; path: string }> = {
			add_story: { name: 'Experience', path: '/profile/work-experience' },
			add_cheat_sheet: { name: 'Cheat Sheets', path: '/profile/cheat-sheets' },
			add_post: { name: 'Portfolio Blog', path: '/profile/posts' }
		};
		for (const capability of TEXT_CREATE_CAPABILITY_NAMES) {
			if (textCreateOwner(kindForTextCreateCapability(capability)) !== 'profile') continue;
			expect(pageFor(capability), capability).toEqual(PROFILE_PAGES[capability]);
		}

		expect(targetingFor('add_letter')!.page({ id: 74, label: 'x' })).toEqual({
			name: 'application',
			path: '/applications/74'
		});
	});

	it('keeps entry_id for the sections it was written for', () => {
		expect(byName.get('edit_work_experience')!.inputSchema.required).toContain('entry_id');
	});

	it('requires a profile and a rationale of every write', () => {
		for (const capability of MCP_CAPABILITIES) {
			const required = byName.get(capability)!.inputSchema.required ?? [];
			expect(required, capability).toContain('profile_id');
			expect(required, capability).toContain('rationale');
		}
	});

	it('declares each capability’s own fields, under the names it coerces', () => {
		for (const capability of MCP_CAPABILITIES) {
			const properties = byName.get(capability)!.inputSchema.properties ?? {};
			for (const field of Object.keys(CAPABILITIES[capability].fields)) {
				// A translation waits for a profile to say it writes in that language.
				if (parseTranslationField(field)) continue;
				expect(Object.keys(properties), capability).toContain(field);
			}
		}
	});
});

describe('translation fields', () => {
	async function referenceProperties(): Promise<Record<string, unknown>> {
		const tools = await toolsFor('write', 'documents', { profileId: 12 }, 'per_section');
		return tools.find((tool) => tool.name === 'edit_reference')!.inputSchema.properties ?? {};
	}

	it('are listed only in the languages the profile writes in', async () => {
		const names = Object.keys(await referenceProperties());
		expect(names).toContain('reference.text.nl');
		expect(names).toContain('reference.author_position.nl');
		expect(names).not.toContain('reference.text.de');
	});

	it('exist only for the columns the overlay translates', async () => {
		// A referee is called the same in every language, so a name has no Dutch.
		expect(Object.keys(await referenceProperties())).not.toContain('reference.author.nl');
	});

	it('say what they are on the property, and that they go stale once', async () => {
		// Once, because the same rule on every field was most of a busy tool's
		// size. Over this server once is the instructions; the chat has no
		// instructions of this server's, so its tool says it.
		const tools = await toolsFor('write', 'documents', { profileId: 12 }, 'per_section');
		const tool = tools.find((t) => t.name === 'edit_reference')!;
		const property = tool.inputSchema.properties?.['reference.text.nl'] as {
			description: string;
		};
		expect(property.description).toContain('Dutch CV');
		expect(tool.description).not.toContain('change its translation too');
		expect(instructionsFor('documents', 'write', 'per_section')).toContain(
			'change its translation too'
		);

		const [chatTool] = await writeToolsFor(['edit_reference'], { profileId: 12 });
		expect(chatTool.description).toContain('".nl" (Dutch)');
		expect(chatTool.description.match(/keeps the old text/g)).toHaveLength(1);
	});

	it('are not offered without a profile to ask', () => {
		const names = Object.keys(byName.get('edit_reference')!.inputSchema.properties ?? {});
		expect(names.some((name) => parseTranslationField(name))).toBe(false);
	});
});

describe('the profile row', () => {
	function propertyNames(tool: { inputSchema: { properties?: Record<string, unknown> } }) {
		return Object.keys(tool.inputSchema.properties ?? {});
	}

	it('edits the six texts without naming an entry', () => {
		// One row, and the key already says whose: an `entry_id` here would be an
		// argument with exactly one right answer for the agent to get wrong.
		const tool = byName.get('edit_profile')!;
		expect(tool.inputSchema.required).toEqual(['profile_id', 'rationale']);
		expect(propertyNames(tool)).toEqual([
			'profile_id',
			'profile.title',
			'profile.subtitle',
			'profile.headline',
			'profile.summary',
			'profile.about_me_text',
			'profile.looking_for_text',
			'rationale'
		]);
	});

	it('cannot reach the name, the contact details or the slug', () => {
		const names = propertyNames(byName.get('edit_profile')!);
		for (const column of ['name', 'slug', 'email_address', 'phone_number', 'linkedin_profile']) {
			expect(names).not.toContain(`profile.${column}`);
		}
	});

	it('takes the Dutch of each text where the profile writes Dutch', async () => {
		const tools = await toolsFor('write', 'documents', { profileId: 12 }, 'per_section');
		const names = propertyNames(tools.find((tool) => tool.name === 'edit_profile')!);
		expect(names).toContain('profile.about_me_text.nl');
		expect(names).not.toContain('profile.about_me_text.de');
	});

	it('is read through read_profile_section, and says where a person edits it', () => {
		const section = byName.get('read_profile_section')!.inputSchema.properties?.section as {
			enum: string[];
		};
		expect(section.enum[0]).toBe('profile');
		expect(pageFor('edit_profile')).toEqual({ name: 'About You', path: '/profile/about' });
		expect(sectionFor('edit_profile')).toBeNull();
	});
});

describe('listPageFor', () => {
	it('has a page for every capability, so no change in the feed is without a link', () => {
		const without = (Object.keys(CAPABILITIES) as Capability[]).filter(
			(capability) => !listPageFor(capability)?.path.startsWith('/')
		);
		expect(without).toEqual([]);
	});

	it('names the list of what a verb about one row changes', () => {
		expect(listPageFor('update_application_status')?.path).toBe('/applications');
		expect(listPageFor('add_jobs')?.path).toBe('/jobs');
		expect(listPageFor('edit_profile')?.path).toBe('/profile/about');
	});
});

describe('sectionFor', () => {
	it('answers null for a capability that is not about a section', () => {
		// It used to cast: `edit_job_details` sliced to "job_details" and was
		// declared a ProfileResourceName. Every caller compared it to a real
		// section name and got the right answer for the wrong reason.
		for (const capability of ENTITY_CAPABILITY_NAMES) {
			expect(sectionFor(capability), capability).toBeNull();
		}
	});

	it('still answers with the section for a generated one', () => {
		expect(sectionFor('edit_work_experience')).toBe('work_experience');
		expect(sectionFor('hide_side_project')).toBe('side_project');
	});
});

describe('what a read scope is shown', () => {
	it('hides the document tools from a record key', async () => {
		const names = (await toolsFor('write', 'record')).map((tool) => tool.name);
		for (const hidden of DOCUMENT_TOOLS) expect(names, hidden).not.toContain(hidden);
	});

	it('shows them to a documents key', async () => {
		const names = (await toolsFor('write', 'documents')).map((tool) => tool.name);
		for (const shown of DOCUMENT_TOOLS) expect(names, shown).toContain(shown);
	});

	it('leaves the write tools alone either way', async () => {
		// The two dimensions are independent: narrowing what a key SEES must not
		// quietly narrow what it may change, or the grading stops being readable.
		const record = (await toolsFor('write', 'record', undefined, 'per_section')).map((t) => t.name);
		const documents = (await toolsFor('write', 'documents', undefined, 'per_section')).map(
			(t) => t.name
		);
		for (const capability of MCP_CAPABILITIES) {
			expect(record, capability).toContain(capability);
			expect(documents, capability).toContain(capability);
		}
	});

	it('gives a read-only record key the narrowest surface there is', async () => {
		const names = (await toolsFor('read', 'record')).map((tool) => tool.name);
		expect(names.every((name) => isReadTool(name))).toBe(true);
		expect(names).toEqual(
			READ_TOOLS.filter((n) => !(DOCUMENT_TOOLS as readonly string[]).includes(n))
		);
	});
});

describe('what the client is told before it sees a tool', () => {
	it('routes a question through the reads it needs', () => {
		// The gap this closes: every other "read this first" in the server is
		// conditioned on a write, so a question that only reads was steered by
		// nothing at all.
		const instructions = instructionsFor('documents');

		expect(instructions).toContain('read_application');
		expect(instructions).toContain('read_job');
		expect(instructions).toContain('read_profile_section');
	});

	it('names no tool a record key cannot call', () => {
		// Same rule as the tool list: pointing an agent at a tool it will never be
		// shown is a retry it has no way to avoid.
		const instructions = instructionsFor('record');
		for (const hidden of DOCUMENT_TOOLS) expect(instructions, hidden).not.toContain(hidden);
	});

	it('still names them to a documents key', () => {
		const instructions = instructionsFor('documents');
		expect(instructions).toContain('read_activity_entry');
		expect(instructions).toContain('list_documents');
	});

	it('names the parts of the product that have no tool', () => {
		// An agent reads a missing tool as a missing feature, and tells the
		// applicant their own app cannot import jobs. Naming the page turns that
		// into an answer; the list is the one the in-app assistant is given, so
		// the two cannot disagree about what the product does.
		const instructions = instructionsFor('documents', 'read');
		for (const area of APP_AREAS) {
			expect(instructions, area.name).toContain(area.name);
		}
		// The addresses are in read_guide's list: with them, this one did not fit.
		expect(instructions).toContain('read_guide');
		expect(instructions).toContain('Send Feedback (/feedback)');
	});

	it('names deleting among the changes that wait for the applicant', () => {
		for (const scope of ['record', 'documents'] as const) {
			expect(instructionsFor(scope), scope).toContain('delete an entry');
		}
	});

	it('hands over the approval link rather than only the news', () => {
		// The URL comes back on every proposal, but what the standing contract
		// prescribes is "say it is waiting" — and a batch of proposals summarised
		// at the end is exactly where the per-call links get dropped.
		for (const scope of ['record', 'documents'] as const) {
			expect(instructionsFor(scope), scope).toContain('review_at');
		}
	});

	it('does not promise a key that asks first that a text lands at once', () => {
		// An agent told that an empty letter takes its text at once said so to the
		// applicant, and the text was waiting for their approval.
		for (const listing of ['generic', 'per_section'] as const) {
			const asks = instructionsFor('documents', 'propose', listing);
			expect(asks, listing).not.toMatch(/at once, as a draft|except on an empty letter/);
			expect(instructionsFor('documents', 'write', listing), listing).toMatch(
				/at once, as a draft|except on an empty letter/
			);
		}
	});

	it('keeps what is true of every key at either scope', () => {
		for (const scope of ['record', 'documents'] as const) {
			const instructions = instructionsFor(scope);
			expect(instructions, scope).toContain('list_profile_sections');
			expect(instructions, scope).toContain('Do not invent history');
			// The first call is also where an agent learns how the applicant wants
			// to be represented, and it can only look for what it was told exists.
			expect(instructions, scope).toContain('standing directives');
		}
	});
});

describe('rules every tool of a kind shares', () => {
	it('are said once, in the instructions, and on no tool of the per-section list', async () => {
		// Each was on up to 32 tools, 46,000 characters of the list between them.
		// Exact text, so a contract that rewords one keeps it on its tools, and
		// this is what notices.
		const tools = await toolsFor('write', 'documents', { profileId: 12 }, 'per_section');
		for (const text of REPEATED_CONTRACT_TEXT) {
			const opening = text.trim().slice(0, 60);
			const on = tools.filter((tool) => tool.description.includes(opening)).map((t) => t.name);
			expect(on, opening).toEqual([]);
			// The closing words: two open differently there, to read as one list.
			expect(instructionsFor('documents', 'write', 'per_section').replaceAll('\n', ' ')).toContain(
				text.replaceAll('\n', ' ').slice(-60)
			);
		}
	});

	it('are on the one tool each governs in the generic list', async () => {
		// One tool per verb says a rule once without the instructions' help, and a
		// client that cuts the instructions short still shows a tool whole.
		const tools = await toolsFor('write', 'documents', { profileId: 12 });
		const carrying = (text: string) =>
			tools
				.filter((tool) => tool.description.includes(text.trim().slice(0, 60)))
				.map((t) => t.name);

		expect(carrying(TAG_MEANINGS)).toEqual(['tag_entry']);
		expect(carrying(DELETE_ONLY_WHEN_ASKED)).toEqual(['delete_entry']);
		expect(carrying(REORDER_ONLY_WHEN_ASKED)).toEqual(['reorder_section']);
		expect(carrying(FIELDS_REPLACED_OUTRIGHT)).toEqual(['edit_entry']);
		// The profile row's own texts kept their own tool, and it says the rule
		// for their translations itself: the instructions no longer do.
		expect(tools.find((tool) => tool.name === 'edit_profile')!.description).toContain(
			'change its translation too'
		);
	});

	it('stay on each tool the chat binds', async () => {
		// The chat prints no instructions of this server's: its tool is all the
		// model has to go on.
		const [edit, del] = await writeToolsFor(['edit_language', 'delete_language'], {
			profileId: 12
		});
		expect(edit.description).toContain('Each field is replaced outright');
		expect(del.description).toContain('Ask only when they have said they want it deleted');
	});

	it('are not told to a key that cannot change anything', () => {
		expect(instructionsFor('documents', 'read', 'per_section')).not.toContain('Every change tool');
		expect(instructionsFor('documents', 'propose', 'per_section')).toContain('Every change tool');
	});
});

describe('the version verbs', () => {
	const kinds = ['letter', 'question', 'story', 'cheat_sheet', 'post'] as const;

	it('can all be reached by an id', () => {
		// Asserted here rather than at module load, where a throw would take the
		// whole server down. A kind added without targeting would ship a tool
		// whose id argument does not exist, and nothing else would notice.
		for (const kind of kinds) {
			const targeting = targetingFor(`add_${kind}_version`);
			expect(targeting?.arg, kind).toBe('text_id');
			expect(targeting?.listTool, kind).toBe('list_texts');
		}
	});

	it('asks for the id, the whole text and a reason', () => {
		const tool = byName.get('add_letter_version');
		expect(tool?.inputSchema.required).toEqual([
			'profile_id',
			'text_id',
			'letter_content',
			'rationale'
		]);
	});

	it('keeps each kind’s fields to itself', () => {
		// The chat merges every live capability's fields into one object for the
		// provider, so four capabilities all offering `content` would be one
		// collision away from a story landing in a cover letter.
		const fields = kinds.flatMap((kind) => Object.keys(CAPABILITIES[`add_${kind}_version`].fields));
		expect(new Set(fields).size).toBe(fields.length);
	});

	it('says in every contract that no version goes', () => {
		for (const kind of kinds) {
			expect(CAPABILITIES[`add_${kind}_version`].contract, kind).toMatch(/removes none/);
		}
	});

	it('is annotated as adding rather than destroying', () => {
		for (const kind of kinds) {
			expect(byName.get(`add_${kind}_version`)?.annotations.destructiveHint, kind).toBe(false);
		}
	});
});

describe('the commit verbs', () => {
	const kinds = ['letter', 'question', 'story', 'cheat_sheet', 'post'] as const;

	it('can all be reached by an id', () => {
		// Same assertion the version verbs get, and needed for the same reason: a
		// kind added without targeting ships a tool whose id argument does not
		// exist, and a check that threw at module load would take the server down
		// rather than fail a test.
		for (const kind of kinds) {
			const targeting = targetingFor(`use_${kind}_version`);
			expect(targeting?.arg, kind).toBe('text_id');
			expect(targeting?.listTool, kind).toBe('list_texts');
		}
	});

	it('asks for the id, the version and a reason', () => {
		const tool = byName.get('use_cheat_sheet_version');
		expect(tool?.inputSchema.required).toEqual([
			'profile_id',
			'text_id',
			'cheat_sheet_version_id',
			'rationale'
		]);
	});

	it('says in the title that it needs approving', () => {
		// The one thing a client reading only `tools/list` can be told, since
		// every other capability's tier depends on values nobody has read yet at
		// that point. These are Tier 2 whatever the row holds, so the promise is
		// safe to make here — and the schema is one integer, which says nothing at
		// all about what it replaces.
		for (const kind of kinds) {
			expect(byName.get(`use_${kind}_version`)?.annotations.title, kind).toContain(
				'needs your approval'
			);
		}
	});

	it('is annotated as destroying rather than adding', () => {
		// It overwrites prose the applicant may have written. Repeating it lands
		// the same text, which is what idempotent means here.
		for (const kind of kinds) {
			expect(byName.get(`use_${kind}_version`)?.annotations.destructiveHint, kind).toBe(true);
			expect(byName.get(`use_${kind}_version`)?.annotations.idempotentHint, kind).toBe(true);
		}
	});
});

describe('the texts, in the tool list', () => {
	it('offers both reads to a read key', async () => {
		const read = await toolsFor('read');
		const names = read.map((tool) => tool.name);
		expect(names).toContain('list_texts');
		expect(names).toContain('read_text');
	});

	it('is not one of the document tools', () => {
		// The documents scope is about material the applicant COLLECTED. A cover
		// letter is their own writing about their own record.
		expect(DOCUMENT_TOOLS).not.toContain('list_texts');
		expect(DOCUMENT_TOOLS).not.toContain('read_text');
	});

	it('tells a client that the areas list is not the whole truth', () => {
		// APP_AREAS said Interview Prep and the application's documents have no
		// tool here, which stopped being true. An agent that believes it refuses
		// work it can do.
		expect(instructionsFor()).toContain('list_texts');
	});
});

describe('the list the server serves', () => {
	it('folds the verbs that differ by section or kind, and keeps every other capability', async () => {
		const names = (await toolsFor('write')).map((tool) => tool.name);
		const folded = MCP_CAPABILITIES.filter(
			(capability) => genericToolFor(capability) || foldedToolFor(capability)
		);

		expect(new Set(names).size).toBe(names.length);
		for (const tool of [...GENERIC_TOOL_NAMES, ...FOLDED_TOOL_NAMES]) {
			expect(names, tool).toContain(tool);
		}
		for (const capability of MCP_CAPABILITIES) {
			expect(names.includes(capability), capability).toBe(!folded.includes(capability));
		}
		// The three upload links are one tool here, and three in the other list.
		const uploads = Object.values(UPLOAD_KINDS);
		expect(names).toContain('request_upload');
		expect(names.filter((name) => (uploads as string[]).includes(name))).toEqual([]);
		// What the per-section list holds, less a tool per section or kind and verb.
		expect(names.length).toBe(
			write.length -
				folded.length -
				uploads.length +
				1 +
				GENERIC_TOOL_NAMES.length +
				FOLDED_TOOL_NAMES.length
		);
	});

	it('is well under half the per-section list', async () => {
		// The reason for the generic verbs, held as a ratio so a tool that grows
		// back into one per section or kind shows up here. Without a profile, as
		// here, the per-section list has no parent lists or translation fields to
		// lose, so this is its best case: 40% when written, 38% on a real profile.
		const size = (tools: unknown[]) => JSON.stringify(tools).length;
		expect(size(await toolsFor('write'))).toBeLessThan(size(write) * 0.45);
	});

	it('stays a list a client with a tool limit takes', async () => {
		// Several clients refuse or cut a server past a few dozen tools. A new
		// capability that is one more kind of something belongs in its fold.
		// Sixty with read_guide (2026-12-23), which is a kind of nothing else here.
		expect((await toolsFor('write')).length).toBeLessThanOrEqual(60);
	});

	it('names no per-section tool it does not list', async () => {
		// A description that points at edit_skill sends an agent looking for a
		// tool this list does not have.
		const tools = await toolsFor('write', 'documents', { profileId: 12 });
		const names = new Set(tools.map((tool) => tool.name));
		const unlisted = [...MCP_CAPABILITIES, ...Object.values(UPLOAD_KINDS)].filter(
			(name) => !names.has(name)
		);
		const text = tools.map((tool) => tool.description).join('\n') + instructionsFor();
		for (const capability of unlisted) {
			expect(text, capability).not.toMatch(new RegExp(`\\b${capability}\\b`));
		}
		// Nor a family of them: no tool here begins with tag_, and none is named
		// for its kind.
		expect(text).not.toContain('tag_*');
		expect(text).not.toMatch(/_<(kind|project|entry|section)>_/);
	});

	it('points its reads at the tools it lists', async () => {
		// The reads say which tool takes what they return, to a read key too.
		for (const scope of ['read', 'write'] as const) {
			const tools = new Map((await toolsFor(scope)).map((tool) => [tool.name, tool.description]));
			expect(tools.get('list_texts'), scope).toContain('use_text_version with "latest_version_id"');
			expect(tools.get('read_text'), scope).toContain('use_text_version takes');
			expect(tools.get('list_media'), scope).toContain('add_screenshot and the set_logo tools');
		}
		const tools = new Map((await toolsFor('write')).map((tool) => [tool.name, tool.description]));
		expect(tools.get('request_upload')).toContain('add_screenshot');
		// A text is started empty, and its start says which kind the version is of.
		expect(tools.get('add_story')).toContain('add_text_version (kind "story")');
	});

	it('tells a write key that the section read says how to change it', async () => {
		const read = (name: string, tools: Awaited<ReturnType<typeof toolsFor>>) =>
			tools.find((tool) => tool.name === name)!.description;

		const writes = read('read_profile_section', await toolsFor('write'));
		expect(writes).toContain('add_entry');
		expect(writes).toContain('tag_entry');

		// A key that cannot write is pointed at no change tool at all.
		const reads = read('read_profile_section', await toolsFor('read'));
		expect(reads).not.toContain('tag_entry');
		expect(reads).not.toContain('add_entry');
	});

	it('gives the tag verb the versions a tag may name', async () => {
		const tools = await toolsFor('write', 'documents', { profileId: 12 });
		expect(tools.find((tool) => tool.name === 'tag_entry')!.description).toContain(
			'fullstack-django'
		);
	});

	it('keeps its instructions inside what a client shows of them', () => {
		// A client in daily use shows a model the first 4,096 characters and cuts
		// the rest without saying what went. The widest key is the longest text.
		// When this fails, shorten a paragraph: one moved to the end is the one
		// that gets cut.
		for (const scope of ['read', 'propose', 'write'] as const) {
			expect(instructionsFor('documents', scope).length, scope).toBeLessThan(4096);
		}
	});

	it('does not call an area out of reach that a key has tools for', () => {
		const listed = (scope: 'read' | 'write') =>
			instructionsFor('documents', scope)
				.split('\n\n')
				.find((paragraph) => paragraph.includes('has no tool here'))!;
		for (const area of ['Job Import', 'Add Jobs', 'Devices']) {
			expect(listed('write'), area).not.toContain(area);
			// A read key can do nothing there.
			expect(listed('read'), area).toContain(area);
		}
		expect(listed('write')).toContain('Salary Prep');
	});

	it('says no rule in its instructions that it says on a tool', () => {
		const generic = instructionsFor('documents', 'write');
		expect(generic).not.toContain('Every change tool');
		expect(generic).not.toContain('What each tag does');
		expect(generic).not.toContain('tag_* tools');
		expect(generic).toContain('tag_entry');

		const perSection = instructionsFor('documents', 'write', 'per_section');
		expect(perSection).toContain('The tag_ tools:');
		expect(perSection).not.toContain('add_entry');
	});
});

describe('set_up_browser', () => {
	it('is offered to a key that may change things, not to a read key', async () => {
		// A propose key may: the approval is the user's, of the command on their
		// own machine.
		const names = async (scope: 'read' | 'propose' | 'write') =>
			(await toolsFor(scope)).map((tool) => tool.name);
		expect(await names('write')).toContain('set_up_browser');
		expect(await names('propose')).toContain('set_up_browser');
		expect(await names('propose')).toContain('list_devices');
		expect(await names('read')).not.toContain('set_up_browser');
	});
});
