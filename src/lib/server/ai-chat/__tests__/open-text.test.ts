/**
 * The letter or answer open beside the chat: whose it has to be, what the
 * prompt says about it, and the tool that writes it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let row: Record<string, unknown> | null = null;
let letter: Record<string, unknown> | undefined;
let trail: Record<string, unknown> | undefined;
let requests: { request: string }[] = [];

vi.mock('#lib/server/db/index.ts', () => {
	const chain = {
		from: () => chain,
		where: () => chain,
		orderBy: () => chain,
		limit: () => Promise.resolve(requests)
	};
	return {
		dbDirect: {
			select: () => chain,
			query: { application_letters: { findFirst: () => Promise.resolve(letter) } }
		}
	};
});
vi.mock('#lib/server/texts/letter-email.ts', () => ({
	replyToText: () => Promise.resolve(letter?.reply_to_record_id ? '## The message it answers' : '')
}));
vi.mock('#lib/server/texts/profile-texts.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/texts/profile-texts.ts')>()),
	readOwnedText: () => Promise.resolve(row),
	summarizeTextVersions: () => Promise.resolve(new Map(trail ? [[3, trail]] : []))
}));

import { CAPABILITIES } from '../capabilities';
import { openTextTool, resolveOpenText } from '../open-text';

const actor = { profileId: 12, isStaff: false };
const open = (kind: 'letter' | 'question' = 'letter') => resolveOpenText(kind, 3, 16, actor);
const promptOf = async (kind?: 'letter' | 'question') => (await open(kind))!.prompt;

beforeEach(() => {
	row = {
		id: 3,
		label: 'Cover letter',
		applicationId: 16,
		committed: null,
		path: '/applications/16/texts/3'
	};
	letter = { letter_type: 'cover_letter', application_id: 16, reply_to_record_id: null };
	trail = undefined;
	requests = [];
	vi.spyOn(CAPABILITIES.add_letter_version, 'current').mockResolvedValue({ text: '' });
	vi.spyOn(CAPABILITIES.add_question_version, 'current').mockResolvedValue({ text: '' });
});

const holds = (text: string) =>
	vi.spyOn(CAPABILITIES.add_letter_version, 'current').mockResolvedValue({ text });

describe('whose text it is', () => {
	it('is nobody’s when the profile does not own it', async () => {
		row = null;
		expect(await open()).toBeNull();
	});

	it('is not open on an application it does not belong to', async () => {
		row = { ...row, applicationId: 17 };
		expect(await open()).toBeNull();
	});

	it('makes the version verb live on that one row, with the page it is on', async () => {
		expect((await open())!.live).toMatchObject({
			capability: 'add_letter_version',
			targets: [{ id: 3, label: 'Cover letter', path: '/applications/16/texts/3' }]
		});
	});
});

describe('what the prompt says', () => {
	it('says an empty letter is empty, and how a cover letter is written', async () => {
		const prompt = await promptOf();
		expect(prompt).toContain('the cover letter is empty');
		expect(prompt).toContain('3-4 paragraphs max');
		expect(prompt).toContain('text_id 3');
	});

	it('prints the newest version whole, and that a change starts from it when unused', async () => {
		holds('Dear Acme, I build things.');
		trail = { count: 2, latest: { id: 9, source: 'manual_edit' } };
		row = { ...row, committed: 'Dear Acme,' };
		const prompt = await promptOf();
		expect(prompt).toContain('(version 2, written by the user themselves)');
		expect(prompt).toContain('Dear Acme, I build things.');
		expect(prompt).toContain('still a change to this one');
	});

	it('says nothing about picking a version that is the letter already', async () => {
		holds('Dear Acme,');
		trail = { count: 1, latest: { id: 9, source: 'ai_revision' } };
		row = { ...row, committed: 'Dear Acme,\r\n' };
		expect(await promptOf()).not.toContain('has not picked this version');
	});

	it('repeats what they asked for earlier, oldest first', async () => {
		requests = [{ request: 'Mention the\nmigration' }, { request: 'No rate' }];
		const prompt = await promptOf();
		expect(prompt.indexOf('- No rate')).toBeLessThan(prompt.indexOf('- Mention the migration'));
	});

	it('does not print a text too long to rewrite', async () => {
		holds('x'.repeat(60_001));
		const prompt = await promptOf();
		expect(prompt).toContain('too long for you to rewrite whole');
		expect(prompt.length).toBeLessThan(10_000);
	});

	it('gives an email the message it answers', async () => {
		letter = { ...letter, letter_type: 'email', reply_to_record_id: 5 };
		const prompt = await promptOf();
		expect(prompt).toContain('### The message it answers');
		expect(prompt).toContain('Answer EVERY question in it');
	});

	it('gives an answer its question whole, and the length rule', async () => {
		row = { ...row, label: 'Notice…', prompt: 'Notice period, and when could you start?' };
		const prompt = await promptOf('question');
		expect(prompt).toContain('Notice period, and when could you start?');
		expect(prompt).toContain('1-2 sentences');
	});

	it.each(['cover_letter', 'email', 'cheat_sheet', 'question'])(
		'names no key of the page editor’s JSON for %s',
		async (type) => {
			letter = { ...letter, letter_type: type };
			const prompt = await promptOf(type === 'question' ? 'question' : 'letter');
			expect(prompt).not.toMatch(/"(?:feedback|text|revisedText)"|revisedText/);
		}
	);
});

describe('the tool', () => {
	it('takes the whole text and one account of it, and never says to stop', () => {
		const tool = openTextTool('add_letter_version', 'letter');
		expect(Object.keys((tool.parameters as { properties: object }).properties)).toEqual([
			'text_id',
			'letter_content',
			'rationale'
		]);
		expect(tool.description).not.toContain('latest_is_current');
	});
});
