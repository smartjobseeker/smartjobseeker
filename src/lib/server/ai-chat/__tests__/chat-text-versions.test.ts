/**
 * A chat turn's version of the open text: written without a click, with what
 * the user typed, and left a card when the write refuses it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const updates: { table: string; values: Record<string, unknown> }[] = [];
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		update: (table: { name: string }) => ({
			set: (values: Record<string, unknown>) => ({
				where: () => {
					updates.push({ table: table.name, values });
					return Promise.resolve();
				}
			})
		})
	}
}));
vi.mock('drizzle-orm', () => ({ and: vi.fn(), eq: vi.fn(), isNull: vi.fn() }));
vi.mock('#lib/server/db/schema.ts', () => ({
	agent_message_proposals: { name: 'proposals' },
	capability_edits: { name: 'edits' },
	application_letters: { name: 'letters' },
	application_questions: { name: 'questions' }
}));
vi.mock('#lib/server/texts/profile-texts.ts', () => ({
	summarizeTextVersions: () => Promise.resolve(new Map([[3, { count: 4, latest: { id: 90 } }]]))
}));
vi.mock('../text-version-capabilities', () => ({
	isTextCapability: (name: string) => /^add_(?:letter|question)_version$/.test(name),
	kindForTextCapability: (name: string) => name.split('_')[1],
	textFieldNames: (kind: string) => ({ content: `${kind}_content`, note: `${kind}_note` })
}));
const execute = vi.fn();
vi.mock('../capabilities', () => ({ executeCapability: (...a: unknown[]) => execute(...a) }));

import { assistantRequest } from '#lib/texts/assistant-requests.ts';
import { writeTextVersions } from '../chat-text-versions';

const actor = { profileId: 12, isStaff: false };
const letter = {
	id: 301,
	capability: 'add_letter_version',
	rationale: 'Cut the second paragraph.',
	fields: { letter_content: 'Dear Acme,' },
	target: { id: 3, label: 'Cover letter' }
};
const write = (message: string, proposals = [letter]) =>
	writeTextVersions({ actor, message, aiChatId: 77, proposals });

beforeEach(() => {
	updates.length = 0;
	execute.mockReset();
	execute.mockResolvedValue({ ok: true, previous: {}, editId: 5, created: null });
});

describe('writeTextVersions', () => {
	it('writes the version with the request and the note, and says which one it is', async () => {
		const outcomes = await write('Make it shorter');

		expect(execute).toHaveBeenCalledWith(
			'add_letter_version',
			letter.target,
			actor,
			{ letter_content: 'Dear Acme,', letter_note: 'Cut the second paragraph.' },
			'chat',
			{ turn: { request: 'Make it shorter', aiChatId: 77 } }
		);
		expect(outcomes.get(301)).toMatchObject({
			disposition: 'version',
			written: { createdRow: { id: 90, label: 'Version 4' }, editId: 5 }
		});
		expect(updates.find((u) => u.table === 'proposals')?.values).toMatchObject({
			disposition: 'version',
			created_row: { id: 90, label: 'Version 4' }
		});
		expect(updates).toContainEqual({ table: 'edits', values: { proposal_id: 301 } });
		expect(updates).toContainEqual({ table: 'letters', values: { ai_chat_id: 77 } });
	});

	it('does not put a button’s wording in their mouth', async () => {
		await write(assistantRequest('draft', 'cover letter'));
		expect(execute.mock.calls[0][5]).toEqual({ turn: { request: null, aiChatId: 77 } });
	});

	it('leaves every other proposal to its card', async () => {
		const outcomes = await write('Move it on', [
			{ ...letter, capability: 'update_application_status' }
		]);
		expect(execute).not.toHaveBeenCalled();
		expect(outcomes.size).toBe(0);
	});

	it('leaves a refused version a card', async () => {
		execute.mockResolvedValue({ ok: false, reason: 'invalid', error: 'word for word' });
		const outcomes = await write('Make it shorter');
		expect(outcomes.get(301)).toEqual({ disposition: 'refused' });
		expect(updates).toEqual([{ table: 'proposals', values: { disposition: 'refused' } }]);
	});
});
