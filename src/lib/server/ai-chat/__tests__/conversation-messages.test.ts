/**
 * Unit tests for replaying a version trail as chat turns. Pure logic over the
 * turn list — the DB read is a thin wrapper and is covered by the shape of the
 * rows these tests feed in.
 */
import { describe, expect, it } from 'vitest';

import { HISTORY_TOKEN_BUDGET, turnsToMessages, type VersionTurn } from '../conversation-messages';

/** A version row with only the fields a given turn actually carries. */
function turn(t: Partial<VersionTurn>): VersionTurn {
	return {
		user_request: null,
		ai_feedback: null,
		content: null,
		source: 'ai_revision',
		...t
	};
}

describe('turnsToMessages', () => {
	it('says a connected app only suggested a version that was not used', async () => {
		const app = turn({ source: 'agent_revision', content: 'Theirs.' });
		const mine = turn({ source: 'manual_edit', content: 'Mine.' });
		const opts = { noun: 'letter', currentContent: 'Mine.' };

		const [asked, replied] = await turnsToMessages([mine, { ...app, unread: true }], opts);
		expect(asked.content).toMatch(/suggested another version of the letter. I have not used it/);
		expect(replied.content).toBe('_It suggested:_\n\nTheirs.');

		const [used] = await turnsToMessages([mine, app], opts);
		expect(used.content).toContain('An app I connected rewrote the letter.');
	});

	it('replays a thread as alternating user/assistant turns', async () => {
		const messages = await turnsToMessages(
			[
				turn({
					source: 'ai_generation',
					ai_feedback: 'Led with your AI work.',
					content: 'Draft one.'
				}),
				turn({
					user_request: 'Make it shorter.',
					ai_feedback: 'Trimmed it.',
					content: 'Draft two.'
				})
			],
			{ noun: 'letter' }
		);

		expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
		// The opening "generate" click carried no message of its own, so the thread
		// would otherwise start on an assistant turn.
		expect(messages[0].content).toBe('Write the first draft of the letter.');
		expect(messages[2].content).toBe('Make it shorter.');
		expect(messages[3].content).toContain('Trimmed it.');
		expect(messages[3].content).toContain('Draft two.');
	});

	it('marks an advice turn as not having changed the text', async () => {
		// The regression this module exists for: advice the applicant agreed to,
		// which never reached a draft, must not read as already applied.
		const messages = await turnsToMessages(
			[
				turn({
					source: 'ai_advice',
					user_request: 'Should I lead with the intro?',
					ai_feedback: 'Yes — the intro seeds every follow-up question.'
				})
			],
			{ noun: 'letter' }
		);

		expect(messages).toHaveLength(2);
		expect(messages[1].content).toContain('the intro seeds every follow-up question');
		expect(messages[1].content).toContain('Advice only');
		expect(messages[1].content).toContain('still needs to be applied');
	});

	it('narrates a review, which the applicant never types a message for', async () => {
		// The editor supplies the review request itself. Recording it as the turn's
		// user_request put words in the applicant's mouth in the UI, so it is no
		// longer stored — but the model still needs to see a turn asking for the
		// critique, or mergeMessageRuns folds it into the previous answer.
		const messages = await turnsToMessages(
			[
				turn({ source: 'ai_generation', content: 'Draft one.' }),
				turn({ source: 'ai_review', ai_feedback: 'The opening buries the ask.' })
			],
			{ noun: 'answer' }
		);

		expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
		expect(messages[2].content).toBe(
			'Review the answer: is it ready to send, or does something need fixing first?'
		);
		expect(messages[3].content).toContain('The opening buries the ask.');
	});

	it('narrates "Write a version from this advice", which records no message', async () => {
		// The button sends the editor's own wording, which is not stored as the
		// applicant's message. Without a turn asking for the draft, it would merge
		// into the advice, and the advice would read as having applied itself.
		const messages = await turnsToMessages(
			[
				turn({ source: 'ai_advice', ai_feedback: 'Lead with the migration.' }),
				turn({ source: 'ai_revision', ai_feedback: 'Led with it.', content: 'Draft one.' })
			],
			{ noun: 'answer' }
		);

		expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
		expect(messages[1].content).toContain('Advice only');
		expect(messages[2].content).toBe('Now write the answer, applying your suggestions above.');
		expect(messages[3].content).toContain('Draft one.');
	});

	it('narrates the same step under a review that only commented', async () => {
		const messages = await turnsToMessages(
			[
				turn({ source: 'ai_generation', content: 'Draft one.' }),
				turn({ source: 'ai_review', ai_feedback: 'The opening buries the ask.' }),
				// The step asked for a draft and got more advice; still the step.
				turn({ source: 'ai_advice', ai_feedback: 'Which ask should it open on?' })
			],
			{ noun: 'letter' }
		);

		expect(messages.map((m) => m.role)).toEqual([
			'user',
			'assistant',
			'user',
			'assistant',
			'user',
			'assistant'
		]);
		expect(messages[4].content).toBe('Now write the letter, applying your suggestions above.');
		expect(messages[5].content).toContain('Which ask should it open on?');
	});

	it('does not narrate advice on a self-written version as a request to write', async () => {
		// "Get advice" with a blank box, after a version the applicant wrote. It
		// has no message either, but nothing there asked for a draft.
		const messages = await turnsToMessages(
			[
				turn({ source: 'manual_edit', content: 'My own wording.' }),
				turn({ source: 'ai_advice', ai_feedback: 'Name the migration.' })
			],
			{ noun: 'answer' }
		);

		expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
		expect(messages.map((m) => m.content).join('\n')).not.toContain('applying your suggestions');
	});

	it('points at the current draft instead of quoting it a second time', async () => {
		const current = 'The letter as it stands.';
		const messages = await turnsToMessages(
			[
				turn({
					user_request: 'Rewrite it.',
					ai_feedback: 'Done.',
					content: current
				})
			],
			{ noun: 'letter', currentContent: current }
		);

		expect(messages[1].content).not.toContain(current);
		expect(messages[1].content).toContain('shown in full above');
	});

	it('still quotes superseded drafts, so earlier wording can be restored', async () => {
		const messages = await turnsToMessages(
			[
				turn({
					user_request: 'Add the Initech migration.',
					ai_feedback: 'Added.',
					content: 'Older draft, with Initech.'
				}),
				turn({
					user_request: 'Shorter.',
					ai_feedback: 'Trimmed.',
					content: 'Current draft.'
				})
			],
			{ noun: 'letter', currentContent: 'Current draft.' }
		);

		expect(messages[1].content).toContain('Older draft, with Initech.');
		expect(messages[3].content).toContain('shown in full above');
	});

	it('replays a version the applicant wrote themselves as their own turn', async () => {
		const messages = await turnsToMessages(
			[turn({ source: 'manual_edit', content: 'My own wording.' })],
			{ noun: 'answer' }
		);

		expect(messages).toHaveLength(1);
		expect(messages[0].role).toBe('user');
		expect(messages[0].content).toContain('I wrote this version of the answer');
		expect(messages[0].content).toContain('My own wording.');
	});

	it('merges consecutive same-role turns', async () => {
		// "Delete response, keep my message" leaves a user turn with no reply; the
		// next message would otherwise arrive as a second user turn in a row.
		const messages = await turnsToMessages(
			[turn({ user_request: 'First ask.' }), turn({ user_request: 'Second ask.' })],
			{ noun: 'letter' }
		);

		expect(messages).toHaveLength(1);
		expect(messages[0].role).toBe('user');
		expect(messages[0].content).toContain('First ask.');
		expect(messages[0].content).toContain('Second ask.');
	});

	it("uses the entity's own noun", async () => {
		const messages = await turnsToMessages(
			[
				turn({
					source: 'ai_advice',
					user_request: 'Thoughts?',
					ai_feedback: 'Some.'
				})
			],
			{ noun: 'sheet' }
		);

		expect(messages[1].content).toContain('I did not change the sheet');
	});

	it('drops the oldest turns when the thread exceeds its token budget', async () => {
		// ~4 chars/token, so this alone is twice the whole thread's budget.
		const big = 'x'.repeat(HISTORY_TOKEN_BUDGET * 4 * 2);
		const messages = await turnsToMessages(
			[
				turn({
					user_request: 'Oldest ask.',
					ai_feedback: 'Old reply.',
					content: big
				}),
				turn({ user_request: 'Newest ask.', ai_feedback: 'New reply.' })
			],
			{ noun: 'letter' }
		);

		const joined = messages.map((m) => m.content).join('\n');
		expect(joined).toContain('Newest ask.');
		expect(joined).not.toContain('Oldest ask.');
	});

	it('opens on a user turn so it can follow a system message', async () => {
		// ~4 chars/token, so this alone is twice the whole thread's budget.
		const big = 'x'.repeat(HISTORY_TOKEN_BUDGET * 4 * 2);
		const messages = await turnsToMessages(
			[
				turn({
					source: 'ai_generation',
					ai_feedback: 'Opening note.',
					content: big
				}),
				turn({ user_request: 'Now change it.', ai_feedback: 'Changed.' })
			],
			{ noun: 'letter' }
		);

		expect(messages[0].role).toBe('user');
	});

	it('returns nothing for an empty trail', async () => {
		expect(await turnsToMessages([], { noun: 'letter' })).toEqual([]);
	});
});
