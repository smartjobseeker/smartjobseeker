/**
 * The parts of the pass over stored data that need no database: the
 * expression a table is narrowed down with, which stored AI calls count as a
 * reading of a posting, and how one row is cleaned.
 *
 * The expression may let through too much; it must never let through too
 * little, or a person who asked to be removed stays in the rows it skipped.
 * So it is held here against the matcher the imports use, spelling by
 * spelling.
 *
 * The pass itself runs against a real database in the cloud tree
 * (`posting-removal-db.test.ts`), with the imports it has to agree with, and
 * there the expression is run by Postgres.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

import { promptTemplates } from '#lib/server/ai-chat/prompt-templates.ts';
import { cleanedColumns, isPostingRead, POSTING_READS, prefilterPattern } from '../apply-removals';
import { buildRemover, REMOVED_MARK, type RemovalEntry } from '../person-removal';
import { SPELLING_LIST, SPELLINGS } from './removal-spellings';

const entry = (over: Partial<RemovalEntry>): RemovalEntry => ({
	names: [],
	emails: [],
	phones: [],
	texts: [],
	...over
});

// The constructs used are spelled the same in Postgres and here, so the
// pattern can be tried without a database. Postgres runs it with `~*`, where
// a dot also matches a line break: the `s` flag.
const lets = (entries: RemovalEntry[], text: string) =>
	new RegExp(prefilterPattern(entries)!, 'is').test(text);

describe('prefilterPattern', () => {
	const list = SPELLING_LIST;
	const spellings = SPELLINGS;

	it('is null for an empty list, so no table is read at all', () => {
		expect(prefilterPattern([])).toBeNull();
		expect(prefilterPattern([entry({ names: ['Dana'] })])).toBeNull();
	});

	const remover = buildRemover(list);

	it.each(spellings)('lets through: %s', (text) => {
		// The premise: the matcher removes it. Without that the case proves nothing.
		expect(remover.matches(text)).toBe(true);
		expect(lets(list, text)).toBe(true);
	});

	// A feed's record and a model's answer are JSON, and the database reads
	// them as the text they are stored as: a line break is `\n`, a quote `\"`.
	it.each(spellings)('lets it through inside JSON: %s', (text) => {
		const stored = JSON.stringify({ title: 'Engineer', body: `Intro.\n${text}\nOutro.` });
		expect(remover.matches(stored)).toBe(true);
		expect(lets(list, stored)).toBe(true);
	});

	it.each(spellings)('lets it through inside JSON kept as a string in JSON: %s', (text) => {
		const stored = JSON.stringify({ payload: JSON.stringify({ body: `Intro.\n${text}` }) });
		expect(remover.matches(stored)).toBe(true);
		expect(lets(list, stored)).toBe(true);
	});

	it('does not let through a text that holds none of it', () => {
		expect(lets(list, 'Senior Python engineer at Acme Corp, 40 hours, 60,000 a year.')).toBe(false);
	});

	it('does not find a number in digits that only come in the same order', () => {
		const number = [entry({ phones: ['07700 900123'] })];
		expect(lets(number, 'call 07700 900 123')).toBe(true);
		// A model's answer with the space written as JSON's numbered escape.
		const escaped = '{"phone":"07700\\u00a0900\\u00a0123"}';
		expect(escaped).toContain('\\u00a0');
		expect(buildRemover(number).matches(escaped)).toBe(true);
		expect(lets(number, escaped)).toBe(true);
		// Another digit in between: not this number.
		expect(lets(number, '7 rooms, 0 pets, 0 pools, 9 floors, 5 lifts, 0 0 1 2 3')).toBe(false);
	});

	// A name in another script, or one too short to narrow by: no piece of it
	// is safe to look for, so every row is read and the matcher decides.
	it('lets every text through when a listed value has nothing to narrow by', () => {
		for (const name of ['Иван Петров', 'Jo Li Wu']) {
			const pattern = prefilterPattern([entry({ names: [name], emails: ['dana.reyes@acme.io'] })]);
			expect(pattern).toBe('');
			expect(new RegExp(pattern!, 'is').test('anything at all')).toBe(true);
		}
	});

	it('narrows by the longer side of an address', () => {
		const company = [entry({ emails: ['info@acme-corp.example.com'] })];
		expect(lets(company, 'Mail info(at)acme-corp.example.com now')).toBe(true);
		expect(lets(company, 'For more info see our company page')).toBe(false);
		const person = [entry({ emails: ['dana.reyes@gmail.com'] })];
		expect(lets(person, 'dana.reyes [at] gmail.com')).toBe(true);
		expect(lets(person, 'write to someone.else@gmail.com')).toBe(false);
	});

	it('holds only what Postgres spells the same way', () => {
		// Plain letters and digits, an escaped dot or plus, alternation, and one
		// group for what may stand between a number's digits. No lookbehind, no Unicode classes, no `\s`
		// or `\w`: each of those reads differently in Postgres, or by its locale.
		const pattern = prefilterPattern([...list, entry({ emails: ['a.b+c@d-e.example.com'] })])!;
		const pieces = /\(\?:\\\\u\[0-9a-f\]\{4\}\|\[\^0-9\]\)\*|[a-z0-9_|]|\\[.+]|\(\?:|\)/g;
		expect(pattern.replace(pieces, '')).toBe('');
	});
});

describe('isPostingRead', () => {
	it('goes by the label a stored call carries', () => {
		expect(isPostingRead({ prompt_key: 'extract_job_data', opening: null })).toBe(true);
		expect(isPostingRead({ prompt_key: 'score_job_match', opening: null })).toBe(true);
		expect(isPostingRead({ prompt_key: 'write_cover_letter', opening: null })).toBe(false);
		// A label this code does not know is not a reading: it is left and counted.
		expect(isPostingRead({ prompt_key: 'something_new', opening: null })).toBe(false);
	});

	it('goes by how the instructions open for a call from before the label', () => {
		const read = 'You are a job vacancy data extraction specialist. Extract structured information';
		const letter = 'You are an expert career coach writing a cover letter for a Software Engineer.';
		expect(isPostingRead({ prompt_key: null, opening: read })).toBe(true);
		expect(isPostingRead({ prompt_key: '', opening: `\n${read}` })).toBe(true);
		expect(isPostingRead({ prompt_key: null, opening: letter })).toBe(false);
		expect(isPostingRead({ prompt_key: null, opening: null })).toBe(false);
	});

	it('does not let the opening overrule a label', () => {
		const read = 'You are a job vacancy data extraction specialist.';
		expect(isPostingRead({ prompt_key: 'write_cover_letter', opening: read })).toBe(false);
	});
});

/**
 * Every prompt whose answer is NOT a reading of a posting, and why it is the
 * user's own. A pass leaves these alone, also where they name someone on the
 * list.
 *
 * A new prompt fails the test below until it is put here or in
 * `POSTING_READS`. The question to ask: is the answer the machine's reading of
 * an imported page (fields, a score, a selection), or a text or record that
 * belongs to the user?
 */
const USERS_OWN: Record<string, string[]> = {
	'a conversation with the assistant': [
		'personal_agent_chat_agent',
		'personal_agent_chat',
		'personal_agent_chat_capable'
	],
	"the user's own record of an application: their messages and notes": [
		'derive_record_metadata',
		'digest_activity_entry',
		'summarize_application'
	],
	'an answer to an application question, written for or with the user': [
		'answer_application_question',
		'write_or_advise_application_question',
		'review_application_question',
		'revise_application_question',
		'advise_application_question',
		'followup_application_question',
		'extract_qa_pairs'
	],
	'an interview story': [
		'write_star_story',
		'write_or_advise_star_story',
		'advise_star_story',
		'review_star_story',
		'followup_star_story'
	],
	'a preparation sheet or cheat sheet': [
		'write_prep_sheet',
		'write_or_advise_prep_sheet',
		'advise_prep_sheet',
		'review_prep_sheet',
		'followup_prep_sheet',
		'write_cheat_sheet',
		'write_or_advise_cheat_sheet',
		'advise_cheat_sheet',
		'review_cheat_sheet'
	],
	'a post': ['write_or_advise_post', 'advise_post', 'review_post', 'followup_post'],
	'a letter': [
		'write_cover_letter',
		'advise_cover_letter',
		'review_cover_letter',
		'write_or_advise_cover_letter',
		'followup_letter',
		'followup'
	],
	'an email, written for or with the user': [
		'write_email',
		'write_or_advise_email',
		'advise_email',
		'review_email'
	],
	"the user's own documents, code and profile": [
		'extract_document',
		'propose_project_from_code',
		'write_achievement_from_answer',
		'ask_project_interview_questions',
		'write_project_from_interview',
		'suggest_job_titles'
	]
};

describe('POSTING_READS', () => {
	const own = Object.values(USERS_OWN).flat();
	const known = Object.keys(promptTemplates);

	it('puts every prompt on one side or the other', () => {
		const unplaced = known.filter((key) => !POSTING_READS.has(key) && !own.includes(key));
		expect(unplaced).toEqual([]);
	});

	it('puts no prompt on both sides', () => {
		expect(own.filter((key) => POSTING_READS.has(key))).toEqual([]);
	});

	it('names only prompts that exist', () => {
		// A renamed prompt would otherwise drop out of the pass without a word.
		expect([...POSTING_READS, ...own].filter((key) => !known.includes(key))).toEqual([]);
	});
});

describe('cleanedColumns', () => {
	const remover = buildRemover([entry({ names: ['Dana Reyes'] })]);

	it('returns only the columns that changed, text as text and JSON as JSON', () => {
		const row = {
			id: 7,
			match_summary: 'Good fit. Dana Reyes is the contact.',
			reasoning: 'Python fits.',
			strengths: ['Reach Dana Reyes early', 'Python'],
			gaps: null
		};
		expect(
			cleanedColumns(row, ['match_summary', 'reasoning', 'strengths', 'gaps'], remover)
		).toEqual({
			changes: {
				match_summary: `Good fit. ${REMOVED_MARK} is the contact.`,
				strengths: [`Reach ${REMOVED_MARK} early`, 'Python']
			},
			removed: 2
		});
	});

	it('does not look at a column it was not given', () => {
		const row = { title: 'By Dana Reyes', note: 'Dana Reyes' };
		expect(cleanedColumns(row, ['title'], remover).changes).toEqual({
			title: `By ${REMOVED_MARK}`
		});
	});

	it('changes nothing in a row that names nobody', () => {
		expect(cleanedColumns({ a: 'x', b: { c: ['y'] } }, ['a', 'b'], remover)).toEqual({
			changes: {},
			removed: 0
		});
	});
});
