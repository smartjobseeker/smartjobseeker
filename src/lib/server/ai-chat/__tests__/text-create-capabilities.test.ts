/**
 * Tests for the verbs that START a text.
 *
 * The property every one of these is about: a create decides what NAMES the row
 * and nothing else. The version verbs guarantee that a text changes only when a
 * person takes a version from its timeline, and a create that could carry
 * content would walk around that guarantee on the one row where it matters
 * most: a new one, which has no timeline and no diff and would simply BE
 * whatever the agent sent. A suite that only checked "a row was written" would
 * pass just as happily for the implementation that broke it.
 *
 * The second thing under test is the split the letter introduced. Two kinds
 * hang off the profile and are named by a title; one hangs off an application
 * and is named by its type. Everything downstream of that — what it targets,
 * what it authorizes, which list it checks for a duplicate — differs, and the
 * cases below are paired so a branch that answers the profile's question for an
 * application fails rather than passing quietly.
 *
 * The third is the question, which hangs off an application like a letter and
 * is named by what the employer asked. Its line used to be the absence of the
 * verb and is now its contract, so the contract is under test as much as the
 * code, along with the one check the code adds: a duplicate is the whole
 * question, not the line the list cuts it to.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));

/**
 * Labels already on the profile, or on the application, per test. An object
 * where the label is not the whole of it: a question's label is cut short, and
 * `prompt` is what it actually asks.
 */
let existing: (string | { label: string; prompt: string })[] = [];
/** The one application this profile owns. */
const OWNED_APPLICATION = 55;

/**
 * The entries on profile 12 a story can be about. Another profile's role is
 * 900, which is nowhere in here: that is the whole of the ownership check.
 */
const SUBJECTS = [
	{ kind: 'work_experience', id: 3, label: 'Backend Engineer at Acme Corp' },
	{
		kind: 'work_experience_project',
		id: 8,
		label: 'Billing rewrite (Backend Engineer at Acme Corp)'
	},
	{ kind: 'side_project', id: 5, label: 'Home NAS' }
];

const inserted = vi.fn();
const listed = vi.fn();
const removed = vi.fn();

/** What `read` hands back for the created row, and how full its timeline is. */
let textRow: {
	id: number;
	label: string;
	applicationId: number | null;
	committed: string | null;
} | null = null;
let versionCount = 0;

vi.mock('../entity-versions', async (importOriginal) => ({
	...(await importOriginal<typeof import('../entity-versions')>()),
	countVersions: () => Promise.resolve(versionCount)
}));

vi.mock('#lib/server/applications/profile-applications.ts', () => ({
	readProfileApplication: (id: number, profileId: number) =>
		Promise.resolve(
			id === OWNED_APPLICATION && profileId === 12
				? { id, job_title: 'Staff Engineer', job_company: 'Acme' }
				: null
		)
}));

vi.mock('#lib/server/texts/profile-texts.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/texts/profile-texts.ts')>();

	const stub = (kind: 'letter' | 'question' | 'story' | 'cheat_sheet') => {
		const def = actual.TEXT_KINDS[kind];
		const create = def.create;
		return {
			...def,
			list: (profileId: number, opts: { applicationId?: number; limit: number }) => {
				listed(kind, profileId, opts);
				return Promise.resolve(
					existing.map((entry, index) => ({
						id: index + 1,
						...(typeof entry === 'string' ? { label: entry } : entry),
						applicationId: null,
						committed: null,
						path: `/texts/${kind}/${index + 1}`
					}))
				);
			},
			// The created row as a later read finds it. Null by default, so a test
			// that does not set one exercises "it is gone already".
			read: (id: number, profileId: number) =>
				Promise.resolve(
					textRow && profileId === 12 ? { ...textRow, id, path: `/texts/${kind}/${id}` } : null
				),
			create: {
				...create,
				...(create.about
					? {
							about: {
								...create.about,
								options: (profileId: number) => Promise.resolve(profileId === 12 ? SUBJECTS : [])
							}
						}
					: {}),
				remove: (id: number, ownerId: number) => {
					removed(kind, id, ownerId);
					return Promise.resolve();
				},
				insert: (
					ownerId: number,
					value: string,
					_name?: string | null,
					about?: { kind: string; id: number } | null
				) => {
					inserted(kind, ownerId, value, ...(about ? [about] : []));
					return Promise.resolve({
						id: 77,
						// What the list will call it: the type's label for a letter, and
						// the title or the question itself for the rest. (A real question's
						// label is cut at a hundred characters; nothing here is that long.)
						label:
							create.decides === 'choice'
								? (create.choices.find((choice) => choice.value === value)?.label ?? value)
								: value,
						applicationId: null,
						committed: null,
						path: `/texts/${kind}/77`
					});
				}
			}
		};
	};

	return {
		...actual,
		TEXT_KINDS: {
			...actual.TEXT_KINDS,
			letter: stub('letter'),
			question: stub('question'),
			story: stub('story'),
			cheat_sheet: stub('cheat_sheet')
		}
	};
});

const { QUESTION_MAX, TEXT_CREATE_KIND_NAMES, TEXT_KINDS, TEXT_KIND_NAMES } =
	await import('#lib/server/texts/profile-texts.ts');
const { TEXT_CREATE_CAPABILITIES, TEXT_CREATE_CAPABILITY_NAMES, isTextCreateCapability } =
	await import('../text-create-capabilities');

const ACTOR = { profileId: 12, isStaff: false };
const PROFILE = { id: 12, label: 'their Cheat Sheets' };
const APPLICATION = { id: OWNED_APPLICATION, label: 'Staff Engineer at Acme' };

/** The target each capability is called with: an application, or the profile. */
const targetFor = (capability: (typeof TEXT_CREATE_CAPABILITY_NAMES)[number]) =>
	TEXT_KINDS[capability.slice('add_'.length) as (typeof TEXT_CREATE_KIND_NAMES)[number]].create
		.owner === 'application'
		? APPLICATION
		: PROFILE;

/** The state `validate` is handed, read the way a real call reads it. */
const stateFor = (capability: (typeof TEXT_CREATE_CAPABILITY_NAMES)[number]) =>
	TEXT_CREATE_CAPABILITIES[capability].current(targetFor(capability), ACTOR);

beforeEach(() => {
	existing = [];
	inserted.mockClear();
	listed.mockClear();
	removed.mockClear();
	textRow = { id: 77, label: 'Untitled', applicationId: OWNED_APPLICATION, committed: null };
	versionCount = 0;
});

describe('which kinds may be started at all', () => {
	it('gives every listed kind a create, and no other kind one', () => {
		// The policy is written out in TEXT_CREATE_KIND_NAMES and the mechanism is
		// the optional `create` on the def. This is the test that doc comment
		// promises: the two cannot drift, in either direction. A kind added to the
		// list without an implementation would otherwise ship a tool that throws.
		for (const kind of TEXT_KIND_NAMES) {
			const listedKind = (TEXT_CREATE_KIND_NAMES as readonly string[]).includes(kind);
			expect(Boolean(TEXT_KINDS[kind].create), kind).toBe(listedKind);
		}
	});

	it('starts every kind, and holds a question to what the employer asked', () => {
		// A question was kept out for a release: its label IS what the employer
		// asked, so starting one asserts that a company said something. That line
		// did not go when the verb arrived. It moved into the contract, which is
		// where "only what the applicant told you" is held for every other add,
		// so the contract is what this pins.
		expect(TEXT_CREATE_CAPABILITY_NAMES).toEqual([
			'add_letter',
			'add_question',
			'add_story',
			'add_cheat_sheet',
			'add_post'
		]);
		expect(isTextCreateCapability('add_question')).toBe(true);

		const contract = TEXT_CREATE_CAPABILITIES.add_question.contract;
		expect(contract).toContain('word for word');
		expect(contract).toContain('Do not write one');
		// The question an agent is likeliest to invent is the one it expects in an
		// interview, and that one has a home of its own.
		expect(contract).toContain('add_cheat_sheet');
	});
});

describe('which of the two cheat sheets a create starts', () => {
	it('sends a cheat sheet for one application to the application, from both tools', () => {
		// Two tools start something the applicant calls a cheat sheet. An agent
		// asked for one about a single company picked add_cheat_sheet, the tool
		// named after the thing, and the sheet landed among the profile's, with the
		// ones meant for every application. Each contract has to say where the
		// other kind goes, near the top, where a model choosing a tool reads.
		const general = TEXT_CREATE_CAPABILITIES.add_cheat_sheet.contract;
		const onApplication = TEXT_CREATE_CAPABILITIES.add_letter.contract;

		expect(general).toContain('more than one application');
		expect(general).toContain('add_letter');
		expect(general).toMatch(/letter_type\s+cheat_sheet/);
		expect(onApplication).toContain('ONE application');
		expect(onApplication).toContain('add_cheat_sheet');

		// Before the field rules, not after them.
		expect(general.indexOf('add_letter')).toBeLessThan(general.indexOf('"cheat_sheet_title"'));
		expect(onApplication.indexOf('add_cheat_sheet')).toBeLessThan(
			onApplication.indexOf('"letter_type" is which kind')
		);
	});

	it('offers no company-named title as an example of a general cheat sheet', () => {
		// The shared example pair once included "Initech scaling story", which on
		// the cheat sheet's contract taught exactly the placement it now forbids.
		expect(TEXT_CREATE_CAPABILITIES.add_cheat_sheet.contract).not.toContain('Initech');
	});
});

describe('what a create is allowed to decide', () => {
	it('takes naming fields and offers nowhere to put the text', () => {
		// The whole design in one assertion. A content field here would make the
		// first version of every agent-made text invisible to the timeline that is
		// supposed to gate it. What a create may take is the field its def names,
		// plus the optional name a choice carries where its choice cannot tell two
		// rows apart, and nothing else.
		for (const capability of TEXT_CREATE_CAPABILITY_NAMES) {
			const kind = capability.slice('add_'.length) as (typeof TEXT_CREATE_KIND_NAMES)[number];
			const create = TEXT_KINDS[kind].create;
			const allowed = [
				create.field,
				...(create.decides === 'choice' && create.named ? [create.named.field] : []),
				...(create.about?.kindField ? [create.about.kindField] : []),
				...(create.about ? [create.about.idField] : [])
			];
			const fields = Object.keys(TEXT_CREATE_CAPABILITIES[capability].fields);
			expect(fields, capability).toEqual(allowed);
			expect(TEXT_CREATE_CAPABILITIES[capability].requiredFields, capability).toEqual([
				create.field
			]);
		}
	});

	it('names a letter by its type, and by a title where two share one', () => {
		// The type was a letter's only name, so a second interview cheat sheet on
		// one application was a second row reading "Interview cheat sheet" and the
		// create refused to make it. The title is what tells them apart, and it is
		// optional: the first of a type is named perfectly well by the type.
		expect(Object.keys(TEXT_CREATE_CAPABILITIES.add_letter.fields)).toEqual([
			'letter_type',
			'letter_title',
			'reply_to_entry_id'
		]);
		expect(TEXT_CREATE_CAPABILITIES.add_letter.requiredFields).toEqual(['letter_type']);
	});

	describe("an email's reply link", () => {
		// The Activity entries on the application the letter is started on, as
		// `current` reads them through the letter's `about.options`.
		const state = {
			existing: [],
			about: [{ kind: 'activity_entry', id: 41, label: '2026-03-02 · Two questions from Sam' }]
		};
		const validate = TEXT_CREATE_CAPABILITIES.add_letter.validate;

		it('takes the id alone, with no kind to send', () => {
			expect(validate?.({ letter_type: 'email', reply_to_entry_id: 41 }, state)).toEqual({
				ok: true
			});
		});

		it('is optional: an email may start the thread', () => {
			expect(validate?.({ letter_type: 'email' }, state)).toEqual({ ok: true });
		});

		it('refuses an entry that is not on this application, and lists the ones that are', () => {
			const result = validate?.({ letter_type: 'email', reply_to_entry_id: 7 }, state);
			expect(result).toMatchObject({ ok: false });
			if (result && !result.ok) {
				expect(result.error).toContain('on this application');
				expect(result.error).toContain('41: 2026-03-02 · Two questions from Sam');
			}
		});

		it('goes only with an email', () => {
			const result = validate?.({ letter_type: 'cover_letter', reply_to_entry_id: 41 }, state);
			expect(result).toMatchObject({ ok: false });
			if (result && !result.ok) expect(result.error).toContain('letter_type email');
		});
	});

	it('refuses a second letter that would read the same, and allows a named one', () => {
		const state = { existing: ['Interview cheat sheet'] };
		const validate = TEXT_CREATE_CAPABILITIES.add_letter.validate;

		expect(validate?.({ letter_type: 'cheat_sheet' }, state)).toMatchObject({ ok: false });
		expect(
			validate?.({ letter_type: 'cheat_sheet', letter_title: '  ' }, state),
			'a blank name is no name, so it still collides'
		).toMatchObject({ ok: false });
		expect(
			validate?.({ letter_type: 'cheat_sheet', letter_title: 'Second interview' }, state)
		).toEqual({ ok: true });
		expect(
			validate?.({ letter_type: 'cheat_sheet', letter_title: 'interview cheat sheet' }, state),
			'a name that reproduces the label it was meant to replace is the same duplicate'
		).toMatchObject({ ok: false });
	});

	it('refuses a name longer than the column', () => {
		const tooLong = 'x'.repeat(256);
		expect(
			TEXT_CREATE_CAPABILITIES.add_letter.validate?.(
				{ letter_type: 'cover_letter', letter_title: tooLong },
				{ existing: [] }
			)
		).toMatchObject({ ok: false });
	});

	it('tells the agent its job is only half done', () => {
		const note = TEXT_CREATE_CAPABILITIES.add_cheat_sheet.appliedNote?.(
			{ id: 77, label: 'Freelance vs. permanent' },
			{ name: 'Cheat Sheets', path: '/profile/cheat-sheets' }
		);
		expect(note).toContain('EMPTY');
		expect(note).toContain('add_cheat_sheet_version');
		expect(note).toContain('77');
	});

	it('says in the contract that the text comes later', () => {
		for (const capability of TEXT_CREATE_CAPABILITY_NAMES) {
			const contract = TEXT_CREATE_CAPABILITIES[capability].contract;
			expect(contract, capability).toContain('created empty');
			expect(contract, capability).toContain(`${capability}_version`);
		}
	});

	it('tells the agent a letter needs an application that exists', () => {
		// The failure this heads off is an agent reading "start a new letter" as
		// permission to start the application too, or as a call it can make with
		// no application at all.
		const contract = TEXT_CREATE_CAPABILITIES.add_letter.contract;
		expect(contract).toContain('application_id');
		expect(contract).toContain('does not create the application');
		expect(contract).toContain('cover_letter');
	});
});

describe('validate', () => {
	it('refuses a blank title', async () => {
		const state = await stateFor('add_story');
		expect(TEXT_CREATE_CAPABILITIES.add_story.validate({ story_title: '   ' }, state)).toEqual({
			ok: false,
			error: expect.stringContaining('story_title')
		});
	});

	it('refuses a title the column cannot hold', async () => {
		// varchar(255). Refused here rather than at the insert, where it surfaces
		// as a driver error the agent cannot act on.
		const state = await stateFor('add_cheat_sheet');
		const result = TEXT_CREATE_CAPABILITIES.add_cheat_sheet.validate(
			{ cheat_sheet_title: 'x'.repeat(256) },
			state
		);
		expect(result.ok).toBe(false);
	});

	it('refuses a second one on a subject already covered', async () => {
		// Not a card the applicant declines: a duplicate they have to find and
		// delete. The refusal names the version verb, because adding to the one
		// that exists is what was actually wanted.
		existing = ['Freelance vs. permanent'];
		const state = await stateFor('add_cheat_sheet');
		const result = TEXT_CREATE_CAPABILITIES.add_cheat_sheet.validate(
			{ cheat_sheet_title: 'freelance vs. PERMANENT' },
			state
		);
		expect(result).toEqual({
			ok: false,
			error: expect.stringContaining('add_cheat_sheet_version')
		});
	});

	it('allows a new subject', async () => {
		existing = ['Strengths & Weaknesses'];
		const state = await stateFor('add_cheat_sheet');
		expect(
			TEXT_CREATE_CAPABILITIES.add_cheat_sheet.validate(
				{ cheat_sheet_title: 'Freelance vs. permanent' },
				state
			)
		).toEqual({ ok: true });
	});

	it('refuses a letter type that does not exist', async () => {
		// The two values are the two the page's own New button offers. A free
		// string here would put a letter on the list under a name it has no label
		// for, which is what `letter_type` being a varchar allows and this refuses.
		const state = await stateFor('add_letter');
		const result = TEXT_CREATE_CAPABILITIES.add_letter.validate(
			{ letter_type: 'thank_you_note' },
			state
		);
		expect(result).toEqual({ ok: false, error: expect.stringContaining('cover_letter') });
	});

	it('takes a type the model capitalised its own way', async () => {
		const state = await stateFor('add_letter');
		expect(
			TEXT_CREATE_CAPABILITIES.add_letter.validate({ letter_type: ' Cover_Letter ' }, state)
		).toEqual({ ok: true });
	});

	it('refuses a second letter of a type the application already has', async () => {
		// The duplicate check compares what the LIST calls them, so it catches
		// "cover_letter" against the "Cover letter" row rather than against a
		// column value nobody sees.
		existing = ['Cover letter'];
		const state = await stateFor('add_letter');
		expect(
			TEXT_CREATE_CAPABILITIES.add_letter.validate({ letter_type: 'cover_letter' }, state)
		).toEqual({ ok: false, error: expect.stringContaining('add_letter_version') });
	});

	it('allows the other type on an application that has one already', async () => {
		existing = ['Cover letter'];
		const state = await stateFor('add_letter');
		expect(
			TEXT_CREATE_CAPABILITIES.add_letter.validate({ letter_type: 'cheat_sheet' }, state)
		).toEqual({ ok: true });
	});
});

describe('what it checks for a duplicate', () => {
	it('asks about the application for a letter, and the profile for the rest', async () => {
		await stateFor('add_letter');
		expect(listed).toHaveBeenCalledWith(
			'letter',
			12,
			expect.objectContaining({
				applicationId: OWNED_APPLICATION
			})
		);

		listed.mockClear();
		await stateFor('add_story');
		// Every letter on the profile would answer a question nobody asked, and
		// half of them are on applications this call cannot touch. A story has no
		// application to be scoped by at all.
		expect(listed).toHaveBeenCalledWith(
			'story',
			12,
			expect.not.objectContaining({
				applicationId: expect.anything()
			})
		);
	});
});

describe('apply', () => {
	it('writes the row under the profile it authorized against', async () => {
		const state = await stateFor('add_cheat_sheet');
		const target = await TEXT_CREATE_CAPABILITIES.add_cheat_sheet.apply(
			PROFILE,
			{ cheat_sheet_title: '  Freelance vs. permanent  ' },
			state,
			ACTOR
		);

		expect(inserted).toHaveBeenCalledWith('cheat_sheet', 12, 'Freelance vs. permanent');
		// The row it made, not the profile it was added to. Without this the change
		// log names "their Cheat Sheets" and nothing downstream can say which
		// sheet an accepted proposal produced, or write its first version.
		// The path travels with it because only the row knows it, and the changes
		// feed links the entry to it. Dropped, an agent's new text is the one row
		// in the history nobody can click through to.
		expect(target).toEqual({
			id: 77,
			label: 'Freelance vs. permanent',
			path: '/texts/cheat_sheet/77'
		});
	});

	it('writes a letter under the application, not the profile', async () => {
		// The one that would be silently wrong: 12 is a real application id
		// somewhere, so a create that passed the profile id here would write a
		// letter onto somebody else's application rather than failing.
		const state = await stateFor('add_letter');
		const target = await TEXT_CREATE_CAPABILITIES.add_letter.apply(
			APPLICATION,
			{ letter_type: 'Cover_Letter' },
			state,
			ACTOR
		);

		expect(inserted).toHaveBeenCalledWith('letter', OWNED_APPLICATION, 'cover_letter');
		expect(target).toEqual({ id: 77, label: 'Cover letter', path: '/texts/letter/77' });
	});
});

describe('authorize', () => {
	it('refuses a target that is not the acting profile', async () => {
		expect(
			await TEXT_CREATE_CAPABILITIES.add_story.authorize({ id: 13, label: 'someone else' }, ACTOR)
		).toBe(false);
	});

	it('refuses an application the profile does not own, and takes the one it does', async () => {
		// An application id is a global address the way a profile id is not, so
		// this is the check standing between an agent naming a number and a letter
		// appearing on a stranger's application.
		expect(await TEXT_CREATE_CAPABILITIES.add_letter.authorize(APPLICATION, ACTOR)).toBe(true);
		expect(
			await TEXT_CREATE_CAPABILITIES.add_letter.authorize({ id: 999, label: 'theirs' }, ACTOR)
		).toBe(false);
	});
});

/**
 * Undoing a create, which is the half-done state this verb leaves behind.
 *
 * A create makes a shell and the agent is told to fill it next. When that does
 * not happen the applicant is left with an empty row, and until there was an
 * undo the only way out was to find it on its own page. What the cases below
 * pin is that it stays an undo of THIS add and does not become a delete: the
 * moment anything is on the row or under it, the refusal names the page.
 */
describe('undoing a create', () => {
	const CREATED = { id: 77, label: 'Untitled cheat sheet' };
	const sheet = TEXT_CREATE_CAPABILITIES.add_cheat_sheet;

	it('deletes the row while it is still the empty one it made', async () => {
		await sheet.revert?.(CREATED, {}, ACTOR);

		expect(removed).toHaveBeenCalledWith('cheat_sheet', 77, 12);
	});

	it('scopes a letter’s delete by its application, not by the profile', async () => {
		// The owner column differs per kind, and a delete scoped by the wrong one
		// either matches nothing or matches too much.
		await TEXT_CREATE_CAPABILITIES.add_letter.revert?.(CREATED, {}, ACTOR);

		expect(removed).toHaveBeenCalledWith('letter', 77, OWNED_APPLICATION);
	});

	it('refuses once the text has been written', async () => {
		textRow = {
			id: 77,
			label: 'x',
			applicationId: null,
			committed: 'Salary, Michael, notice period'
		};

		await expect(sheet.revert?.(CREATED, {}, ACTOR)).rejects.toThrow(/has text on it now/);
		expect(removed).not.toHaveBeenCalled();
	});

	it('refuses while a version is waiting in the timeline', async () => {
		// The case that motivated the guard: `add_cheat_sheet` and
		// `add_cheat_sheet_version` arrive as a pair, and they key on different
		// rows so the ordering rule does not connect them. Undoing the create
		// would take a version the applicant has not ruled on yet.
		versionCount = 1;

		await expect(sheet.revert?.(CREATED, {}, ACTOR)).rejects.toThrow(
			/version waiting in its timeline/
		);
		expect(removed).not.toHaveBeenCalled();
	});

	it('does nothing when the row is already gone', async () => {
		textRow = null;

		await expect(sheet.revert?.(CREATED, {}, ACTOR)).resolves.toBeUndefined();
		expect(removed).not.toHaveBeenCalled();
	});

	it('authorizes the undo against the row, where authorize vets the owner', async () => {
		// Load-bearing separation here rather than tidiness: `apply` passes the
		// target's id to `insert` as the owner, so an `authorize` that accepted a
		// text id would file a new letter under a letter.
		expect(await sheet.authorizeRevert?.(CREATED, ACTOR)).toBe(true);
		expect(await sheet.authorize(CREATED, ACTOR)).toBe(false);

		textRow = null;
		expect(await sheet.authorizeRevert?.(CREATED, ACTOR)).toBe(false);
	});
});

/**
 * The question, which is the one kind whose name is not the agent's to choose.
 *
 * Everything else about it is the letter's shape: started under an application
 * the applicant already has, authorized against it, undone under it. What is
 * its own is the field (the question as asked, copied), a bound that is not a
 * column's, and a duplicate check over the whole question.
 */
describe('starting a question', () => {
	const add = () => TEXT_CREATE_CAPABILITIES.add_question;
	const LONG =
		'Describe a time you shipped something under a deadline you did not set. ' +
		'Include what you cut to make it, who you told, and what you would do differently now.';

	it('takes the question and nothing to answer it with', () => {
		expect(Object.keys(add().fields)).toEqual(['question_asked']);
		expect(add().requiredFields).toEqual(['question_asked']);
	});

	it('says the answer is what the version verb writes', () => {
		// "Write the question with add_question_version" would send the agent to
		// rewrite what the employer asked, which is the one thing it must not do.
		const contract = add().contract;
		expect(contract).toMatch(/Write the answer with\s+add_question_version/);
		expect(contract).not.toMatch(/Write the question/);
		expect(contract).toContain('application_id');
		expect(contract).toContain('does not create the application');
	});

	it('refuses a blank question', async () => {
		const state = await stateFor('add_question');
		expect(add().validate({ question_asked: '  \n ' }, state)).toEqual({
			ok: false,
			error: expect.stringContaining('question_asked')
		});
	});

	it('refuses more than one question can be, and says where an answer goes', async () => {
		// The column is `text`, so nothing below would stop a whole form, or a
		// question with its answer appended, landing as one row.
		const state = await stateFor('add_question');
		expect(add().validate({ question_asked: 'x'.repeat(QUESTION_MAX) }, state)).toEqual({
			ok: true
		});
		expect(add().validate({ question_asked: 'x'.repeat(QUESTION_MAX + 1) }, state)).toEqual({
			ok: false,
			error: expect.stringContaining('add_question_version')
		});
	});

	it('refuses the same question again, however it was spaced or capitalised', async () => {
		existing = [
			{ label: 'Why do you want to work here?', prompt: 'Why do you want to work here?' }
		];
		const state = await stateFor('add_question');
		expect(add().validate({ question_asked: 'why do you want\nto work HERE? ' }, state)).toEqual({
			ok: false,
			error: expect.stringContaining('add_question_version')
		});
	});

	it('compares the whole question, not the line the list cuts it to', async () => {
		// Compared by label, a long question sent twice would never match its own
		// shortened label, and two that open the same way would be refused as one.
		existing = [{ label: `${LONG.slice(0, 99)}…`, prompt: LONG }];
		const state = await stateFor('add_question');

		expect(add().validate({ question_asked: LONG }, state)).toMatchObject({ ok: false });
		expect(
			add().validate({ question_asked: `${LONG.slice(0, 120)} And what did it cost?` }, state)
		).toEqual({ ok: true });
	});

	it('checks the application it is started on for a duplicate', async () => {
		await stateFor('add_question');
		expect(listed).toHaveBeenCalledWith(
			'question',
			12,
			expect.objectContaining({ applicationId: OWNED_APPLICATION })
		);
	});

	it('writes the question as it arrived, under the application', async () => {
		// Trimmed and nothing more: a question with its parts on separate lines
		// keeps them, since the answer is judged against exactly this.
		const asked = 'Tell us about:\n- a system you designed\n- one you inherited';
		const state = await stateFor('add_question');
		const target = await add().apply(APPLICATION, { question_asked: `  ${asked}\n` }, state, ACTOR);

		expect(inserted).toHaveBeenCalledWith('question', OWNED_APPLICATION, asked);
		expect(target).toEqual({ id: 77, label: asked, path: '/texts/question/77' });
	});

	it('tells the agent the answer is still to write', () => {
		const note = add().appliedNote?.(
			{ id: 77, label: 'Why do you want to work here?' },
			{ name: 'Applications', path: '/applications' }
		);
		expect(note).toContain('has no answer yet');
		expect(note).toContain('add_question_version');
		expect(note).toContain('77');
	});

	it('is undone under the application it was started on', async () => {
		await add().revert?.({ id: 77, label: 'Why do you want to work here?' }, {}, ACTOR);
		expect(removed).toHaveBeenCalledWith('question', 77, OWNED_APPLICATION);
	});

	it('refuses an application the profile does not own', async () => {
		expect(await add().authorize(APPLICATION, ACTOR)).toBe(true);
		expect(await add().authorize({ id: 999, label: 'theirs' }, ACTOR)).toBe(false);
	});
});

describe('what a story is about', () => {
	// A story can be filed under a role, a project in one, or a side project.
	// The link is optional, so a story about how they work with people stays
	// unlinked, and it may only name an entry on the applicant's own profile.
	const add = TEXT_CREATE_CAPABILITIES.add_story;
	const call = (fields: Record<string, unknown>) =>
		stateFor('add_story').then((state) => ({ state, valid: add.validate(fields, state) }));

	it('offers the pair on a story and on no other kind', () => {
		expect(Object.keys(add.fields)).toEqual(['story_title', 'story_about_kind', 'story_about_id']);
		expect(add.fields.story_about_id).toBe('int');
		expect(add.requiredFields).toEqual(['story_title']);
		expect(add.contract).toContain('"story_about_kind" and "story_about_id" are optional');
		for (const other of ['add_letter', 'add_question', 'add_cheat_sheet', 'add_post'] as const) {
			expect(TEXT_CREATE_CAPABILITIES[other].contract, other).not.toContain('about_kind');
		}
	});

	it('writes a story about a role on that role', async () => {
		const fields = {
			story_title: 'Cutting the release time',
			story_about_kind: 'work_experience',
			story_about_id: 3
		};
		const { state, valid } = await call(fields);
		expect(valid).toEqual({ ok: true });

		await add.apply(PROFILE, fields, state, ACTOR);
		expect(inserted).toHaveBeenCalledWith('story', 12, 'Cutting the release time', {
			kind: 'work_experience',
			id: 3
		});
	});

	it('takes an id sent as a string, the way some models send one', async () => {
		const fields = {
			story_title: 'Self-hosting the family photos',
			story_about_kind: 'side_project',
			story_about_id: '5'
		};
		const { state, valid } = await call(fields);
		expect(valid).toEqual({ ok: true });

		await add.apply(PROFILE, fields, state, ACTOR);
		expect(inserted).toHaveBeenCalledWith('story', 12, 'Self-hosting the family photos', {
			kind: 'side_project',
			id: 5
		});
	});

	it('writes a story with neither field as one about nothing in particular', async () => {
		const fields = { story_title: 'Disagreeing with a manager' };
		const { state, valid } = await call(fields);
		expect(valid).toEqual({ ok: true });

		await add.apply(PROFILE, fields, state, ACTOR);
		expect(inserted).toHaveBeenCalledWith('story', 12, 'Disagreeing with a manager');
	});

	it('refuses half of the pair', async () => {
		for (const half of [{ story_about_kind: 'work_experience' }, { story_about_id: 3 }]) {
			const { valid } = await call({ story_title: 'A story', ...half });
			expect(valid.ok, JSON.stringify(half)).toBe(false);
			if (!valid.ok) expect(valid.error).toContain('go together');
		}
	});

	it('refuses a kind a story cannot be about', async () => {
		const { valid } = await call({
			story_title: 'A story',
			story_about_kind: 'education',
			story_about_id: 1
		});
		expect(valid.ok).toBe(false);
		if (!valid.ok) expect(valid.error).toContain('work_experience_project');
	});

	it('refuses an entry that is not on this profile, and lists the ones that are', async () => {
		const { valid } = await call({
			story_title: 'A story',
			story_about_kind: 'work_experience',
			story_about_id: 900
		});
		expect(valid.ok).toBe(false);
		if (!valid.ok) {
			expect(valid.error).toContain('no work_experience with id 900');
			expect(valid.error).toContain('3: Backend Engineer at Acme Corp');
			// Only that kind: a project's id is no use in a role's field.
			expect(valid.error).not.toContain('Home NAS');
		}
	});

	it('refuses a real id under the wrong kind', async () => {
		// 5 is a side project here, not a role.
		const { valid } = await call({
			story_title: 'A story',
			story_about_kind: 'work_experience',
			story_about_id: 5
		});
		expect(valid.ok).toBe(false);
	});
});
