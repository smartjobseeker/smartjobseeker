/**
 * The label over an AI turn comes from its version row's source, which records
 * the path that wrote it rather than what it is. A message sent after advice
 * (typed, or the "Write a version from this advice" button) goes down the
 * revision path, so the first version it writes is stored as `ai_revision`,
 * and a connected app's writes are all `agent_revision`. Both were labelled
 * "revised" on a first version, with nothing before it to revise.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick, type ComponentProps } from 'svelte';
import ConversationTimeline from './ConversationTimeline.svelte';
import { live } from '#lib/components/live-updates.svelte.ts';
import { draftServer } from '#lib/texts/__tests__/draft-server.ts';
import type { ConversationEntry, TurnLabels } from '#lib/server/ai-chat/entity-versions.ts';

// Scrolling to the latest turn after a navigation; there is no router here.
const refreshAll = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('$app/navigation', () => ({ afterNavigate: () => {}, refreshAll }));

// The clock and timezone the applicant chose, as the `(app)` layout loads them.
vi.mock('$app/state', () => ({
	page: { data: { timeFormat: '24h', userTimezone: 'Asia/Tokyo' } }
}));

const LABELS: TurnLabels = {
	manual_edit: 'Manual edit',
	ai_generation: 'AI drafted answer',
	ai_advice: 'AI recommendations',
	ai_review: 'AI review',
	ai_revision: 'AI revised answer',
	agent_revision: 'Connected app revised answer',
	agent_draft: 'Connected app drafted answer'
};

let nextId = 1;
function turn(t: Omit<ConversationEntry, 'versionId' | 'date'>): ConversationEntry {
	return { versionId: nextId++, date: null, ...t };
}

function renderTimeline(
	conversation: ConversationEntry[],
	props: Partial<ComponentProps<typeof ConversationTimeline>> = {}
) {
	const noop = async () => {};
	return render(ConversationTimeline, {
		conversation,
		aiChatId: 1,
		placeholder: '',
		labels: LABELS,
		onGenerate: noop,
		onReview: noop,
		onSendFollowup: noop,
		onSaveVersion: noop,
		autoMode: true,
		...props
	});
}

describe('ConversationTimeline turn labels', () => {
	it('labels a first version written after advice as a draft', () => {
		renderTimeline([
			turn({ type: 'ai_advice', aiFeedback: 'Lead with the migration.' }),
			turn({ type: 'ai_revision', aiFeedback: 'Led with it.', content: 'Draft one.' })
		]);

		expect(screen.getByText('AI drafted answer')).toBeTruthy();
		expect(screen.queryByText('AI revised answer')).toBeNull();
	});

	it('still labels a change to an earlier version as a revision', () => {
		renderTimeline([
			turn({ type: 'manual_edit', content: 'My own wording.' }),
			turn({
				type: 'ai_revision',
				aiFeedback: 'Tightened it.',
				content: 'Draft two.',
				userRequest: 'Make it shorter.'
			})
		]);

		expect(screen.getByText('AI revised answer')).toBeTruthy();
	});

	it('labels a first version a connected app wrote as its draft', () => {
		renderTimeline([
			turn({ type: 'agent_revision', aiFeedback: 'Wrote it from the job post.', content: 'One.' })
		]);

		expect(screen.getByText('Connected app drafted answer')).toBeTruthy();
		expect(screen.queryByText('Connected app revised answer')).toBeNull();
	});

	it("still labels a connected app's change to an earlier version as a revision", () => {
		renderTimeline([
			turn({ type: 'manual_edit', content: 'My own wording.' }),
			turn({ type: 'agent_revision', aiFeedback: 'Cut it down.', content: 'Two.' })
		]);

		expect(screen.getByText('Connected app revised answer')).toBeTruthy();
	});
});

describe('ConversationTimeline dates', () => {
	it("shows when a turn was written, in the applicant's timezone and clock", () => {
		renderTimeline([
			{
				versionId: nextId++,
				type: 'ai_revision',
				aiFeedback: 'Tightened it.',
				content: 'Draft one.',
				date: new Date('2024-03-05T20:42:00Z')
			}
		]);

		// The next day in Tokyo. Once on the feedback bubble, once on the version.
		expect(screen.getAllByText(/Mar 6, 2024, 05:42/)).toHaveLength(2);
	});
});

describe('ConversationTimeline version text', () => {
	it('is there with the page, formatted, without the editor', () => {
		const { container } = renderTimeline([
			turn({
				type: 'manual_edit',
				content:
					'I moved **billing**.\n\n| Asked | Have |\n|---|---|\n| React | Yes |\n\nKind regards,\nAlex'
			})
		]);

		// Nothing awaited: the text used to wait for the editor to be fetched.
		const text = container.querySelector('.version-text');
		expect(text?.querySelector('strong')?.textContent).toBe('billing');
		// The editor shows a line break in a paragraph, so this does too.
		expect(text?.lastElementChild?.innerHTML).toBe('Kind regards,<br>Alex');
		// And a table, which the editor has no node for and leaves out.
		expect(text?.querySelector('td')?.textContent).toBe('React');
		expect(container.querySelector('.ProseMirror')).toBeNull();
	});
});

describe('ConversationTimeline changes view', () => {
	// The diff is marked `data-diff`; the text itself is not.
	const diff = () => document.querySelector('[data-diff]');

	it('shows the newest version as its text until "Show changes" is clicked', async () => {
		// One word apart, under a fifth of the characters: below the 30% at which
		// a change used to open as a diff by itself.
		renderTimeline([
			turn({
				type: 'manual_edit',
				content: 'Moved our billing service from MySQL to Postgres last spring, with no downtime.'
			}),
			turn({
				type: 'manual_edit',
				content: 'Moved our billing service from MySQL to Postgres last summer, with no downtime.'
			})
		]);

		expect(diff()).toBeNull();
		expect(screen.queryAllByRole('button', { name: 'Hide changes' })).toHaveLength(0);

		await fireEvent.click(screen.getAllByRole('button', { name: 'Show changes' })[0]);
		expect(diff()?.textContent).toContain('summer');

		await fireEvent.click(screen.getAllByRole('button', { name: 'Hide changes' })[0]);
		expect(diff()).toBeNull();
	});

	it('says in a word what the button shows, and which version it compares with', async () => {
		renderTimeline([
			turn({ type: 'manual_edit', content: 'I led a team of four.' }),
			// Advice has no version of its own, so it is not the one compared with.
			turn({ type: 'ai_advice', aiFeedback: 'Say how many.' }),
			turn({ type: 'manual_edit', content: 'I led a team of six.' })
		]);
		expect(screen.queryByText(/Compared with version/)).toBeNull();

		const show = screen.getByRole('button', { name: 'Show changes' });
		expect(show.textContent?.trim()).toBe('Changes');
		await fireEvent.click(show);
		expect(screen.getByText('Compared with version 1')).toBeTruthy();
	});

	it('renders the changes formatted', async () => {
		renderTimeline([
			turn({ type: 'manual_edit', content: 'I moved **billing** to Postgres.' }),
			turn({ type: 'manual_edit', content: 'I moved **billing and search** to Postgres.' })
		]);

		await fireEvent.click(screen.getAllByRole('button', { name: 'Show changes' })[0]);
		expect(diff()?.tagName).toBe('DIV');
		expect(diff()?.querySelector('strong')?.textContent).toBe('billing and search');
		expect(diff()?.textContent).not.toContain('**');
	});
});

describe('ConversationTimeline versions written elsewhere', () => {
	const diff = () => document.querySelector('[data-diff]');

	beforeAll(() => {
		// jsdom lays nothing out, so it has no scrollIntoView.
		Element.prototype.scrollIntoView = vi.fn();
	});

	it('opens a version that arrives while the page is open with its changes showing', async () => {
		const first = turn({ type: 'manual_edit', content: 'I led a team of four.' });
		const { rerender } = renderTimeline([first]);
		expect(diff()).toBeNull();

		const arrived = turn({ type: 'agent_revision', content: 'I led a team of six.' });
		await rerender({ conversation: [first, arrived] });

		expect(diff()?.textContent).toContain('six');
		expect(screen.getAllByRole('button', { name: 'Hide changes' }).length).toBeGreaterThan(0);
	});

	describe('when the live stamp says an agent wrote', () => {
		const stamp = (applied: string) => {
			live.stamp = { unread: 0, notifications: '', changes: null, applied, printed: null };
		};
		beforeEach(() => {
			stamp('1');
			refreshAll.mockClear();
		});
		afterEach(() => {
			live.stamp = null;
		});

		it('reloads, also in the middle of an edit, which stays', async () => {
			const first = turn({ type: 'manual_edit', content: 'I led a team of four.' });
			const { rerender } = renderTimeline([first], { onMarkVersion: vi.fn() });
			await tick();
			expect(refreshAll).not.toHaveBeenCalled();
			await fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
			const editor = await waitFor(() => {
				const found = document.querySelector('[contenteditable="true"]');
				expect(found).toBeTruthy();
				return found;
			});

			stamp('2');
			await waitFor(() => expect(refreshAll).toHaveBeenCalledTimes(1));
			const theirs = { type: 'agent_revision' as const, waiting: true, undecided: true };
			await rerender({
				conversation: [first, turn({ ...theirs, content: 'I led a team of six.' })]
			});
			expect(screen.getByText('Waiting for you')).toBeTruthy();
			// The same editor, not one that starts from the version again.
			expect(document.querySelector('[contenteditable="true"]') === editor).toBe(true);
		});

		it('waits for a turn, which reloads by itself', async () => {
			let done = () => {};
			const onMarkVersion = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
			renderTimeline([turn({ type: 'manual_edit', content: 'I led a team.' })], { onMarkVersion });
			await fireEvent.click(screen.getByRole('button', { name: 'Mark as final' }));

			stamp('2');
			await tick();
			expect(refreshAll).not.toHaveBeenCalled();
			done();
			await waitFor(() => expect(refreshAll).toHaveBeenCalledTimes(1));
		});
	});

	it('does not open the diffs of another text opened on the same page', async () => {
		const { rerender } = renderTimeline([turn({ type: 'manual_edit', content: 'First text.' })]);

		await rerender({
			conversation: [
				turn({ type: 'manual_edit', content: 'Another text.' }),
				turn({ type: 'agent_revision', content: 'Another text, revised.' })
			]
		});

		expect(diff()).toBeNull();
	});
});

describe('ConversationTimeline with and without the assistant', () => {
	const button = (name: string) => screen.queryByRole('button', { name });
	const trail = () => [
		turn({ type: 'manual_edit', content: 'My own wording.' }),
		turn({
			type: 'ai_advice',
			aiFeedback: 'Lead with the migration.',
			userRequest: 'What should I emphasize?'
		})
	];
	const onDelete = async () => {};

	beforeAll(() => {
		Element.prototype.scrollIntoView = vi.fn();
	});

	it('has AI steps of its own where the assistant cannot write', () => {
		renderTimeline(trail(), { onDelete });

		expect(screen.getByPlaceholderText(/Message the AI/)).toBeTruthy();
		for (const name of [
			'Send to AI',
			'AI review',
			'Write a version from this advice',
			'Delete response'
		])
			expect(button(name), name).toBeTruthy();
		expect(button('Review with assistant')).toBeNull();
		expect(button('Ask for changes')).toBeNull();
	});

	it('offers its starting steps until there is a thread, then only a message', async () => {
		const { rerender } = renderTimeline([], { aiChatId: null });
		expect(button('Write a draft')).toBeTruthy();
		expect(button('Get advice')).toBeTruthy();
		expect(button('Send to AI')).toBeTruthy();
		expect(screen.getByPlaceholderText(/leave blank/i)).toBeTruthy();

		await rerender({ aiChatId: 1 });
		expect(button('Write a draft')).toBeNull();
		expect(button('Get advice')).toBeNull();
		expect(button('Send to AI')).toBeTruthy();
		expect(screen.getByPlaceholderText(/message the ai/i)).toBeTruthy();
	});

	it('leaves every AI step to the assistant where it can', () => {
		renderTimeline(trail(), {
			onDelete,
			onAskAssistant: async () => {},
			onOpenAssistant: async () => {}
		});

		expect(screen.queryByPlaceholderText(/Message the AI/)).toBeNull();
		for (const name of [
			'Send to AI',
			'AI review',
			'Write a version from this advice',
			'Delete response',
			// "Edit" on the version does this.
			'Write my own'
		])
			expect(button(name), name).toBeNull();
		// Once each: a second one below would be the same button again.
		for (const name of ['Review with assistant', 'Ask for changes', 'Edit', 'Delete turn'])
			expect(screen.getAllByRole('button', { name }), name).toHaveLength(1);
	});

	it('offers to write it yourself while there is no version', () => {
		renderTimeline(trail().slice(1), {
			onAskAssistant: async () => {},
			onOpenAssistant: async () => {}
		});
		expect(button('Write my own')).toBeTruthy();
		expect(button('Edit')).toBeNull();
	});

	it('does not ask for a review of an edit that was not saved', async () => {
		const onAskAssistant = vi.fn(async () => {});
		renderTimeline([turn({ type: 'manual_edit', content: 'My own wording.' })], {
			onAskAssistant,
			onSaveVersion: async () => {
				throw new Error('Not saved.');
			}
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Save & review with assistant' }));
		await screen.findByText('Not saved.');
		expect(onAskAssistant).not.toHaveBeenCalled();
	});
});

describe('ConversationTimeline with a stored draft', () => {
	const button = (name: string) => screen.queryByRole('button', { name });
	const editorText = () => document.querySelector('[contenteditable="true"]')?.textContent;

	beforeAll(() => {
		Element.prototype.scrollIntoView = vi.fn();
	});
	afterEach(() => vi.unstubAllGlobals());

	function withDraft(conversation: ConversationEntry[], baseVersionId: number | null) {
		const stored = { content: 'I led a team of six.', baseVersionId, revision: 'stored' };
		const server = draftServer(stored);
		const onSaveVersion = vi.fn(async () => {});
		renderTimeline(conversation, {
			onSaveVersion,
			draftSource: { kind: 'question', id: 3, stored }
		});
		return { server, onSaveVersion };
	}

	it('opens the version being edited with what was typed, and saves it from there', async () => {
		const version = turn({ type: 'manual_edit', content: 'I led a team of four.' });
		const { onSaveVersion } = withDraft([version], version.versionId);

		await waitFor(() => expect(editorText()).toBe('I led a team of six.'));
		await fireEvent.click(button('Save as version 2')!);
		await waitFor(() => expect(button('Edit')).toBeTruthy());
		expect(onSaveVersion).toHaveBeenCalledWith('I led a team of six.', {});
	});

	it('shows the version it is of when a newer one arrived since', async () => {
		const version = turn({ type: 'manual_edit', content: 'I led a team of four.' });
		const newer = turn({ type: 'agent_revision', content: 'I led four people.' });
		withDraft([version, newer], version.versionId);

		await waitFor(() => expect(editorText()).toBe('I led a team of six.'));
		expect(button('Save & continue here')).toBeTruthy();
	});

	it('saves an edit of an older version as the newest one, keeping those between', async () => {
		const version = turn({ type: 'manual_edit', content: 'I led a team of four.' });
		const newer = turn({ type: 'manual_edit', content: 'I led four people.' });
		const { onSaveVersion } = withDraft([version, newer], version.versionId);

		await waitFor(() => expect(editorText()).toBe('I led a team of six.'));
		await fireEvent.click(button('Save as version 3')!);
		await waitFor(() => expect(onSaveVersion).toHaveBeenCalledWith('I led a team of six.', {}));
	});

	it('removes the later versions only once that is confirmed', async () => {
		const version = turn({ type: 'manual_edit', content: 'I led a team of four.' });
		const newer = turn({ type: 'manual_edit', content: 'I led four people.' });
		const { onSaveVersion } = withDraft([version, newer], version.versionId);

		await waitFor(() => expect(editorText()).toBe('I led a team of six.'));
		await fireEvent.click(button('Save & continue here')!);
		expect(onSaveVersion).not.toHaveBeenCalled();
		await fireEvent.click(screen.getAllByRole('button', { name: 'Save & continue here' }).at(-1)!);
		await waitFor(() =>
			expect(onSaveVersion).toHaveBeenCalledWith('I led a team of six.', {
				deleteAfterVersionId: version.versionId,
				lastShownId: newer.versionId
			})
		);
	});

	it.each([null, 9999])('opens as a text of its own without its version (%s)', async (base) => {
		withDraft([turn({ type: 'manual_edit', content: 'I led a team of four.' })], base);

		await waitFor(() => expect(editorText()).toBe('I led a team of six.'));
		expect(button('Save my version')).toBeTruthy();
		// One draft per text: a second editor would write over it.
		expect(button('Edit')?.hasAttribute('disabled')).toBe(true);
	});

	it('asks before throwing it away', async () => {
		const version = turn({ type: 'manual_edit', content: 'I led a team of four.' });
		const { server } = withDraft([version], version.versionId);

		await fireEvent.click(button('Discard')!);
		expect(screen.getByText('Discard your edits?')).toBeTruthy();
		expect(server.draft).not.toBeNull();

		await fireEvent.click(screen.getAllByRole('button', { name: 'Discard' }).at(-1)!);
		await waitFor(() => expect(button('Edit')).toBeTruthy());
		expect(server.draft).toBeNull();
	});
});

describe('ConversationTimeline deletes', () => {
	const advice = (aiFeedback: string) => turn({ type: 'ai_advice', aiFeedback });
	const version = (content: string) => turn({ type: 'manual_edit', content });
	const dialog = () => screen.queryByText('This cannot be undone.', { exact: false });

	it('deletes a last reply that wrote no version without asking', async () => {
		const onDelete = vi.fn(async () => {});
		const last = advice('Lead with the migration.');
		renderTimeline([version('Draft one.'), last], { onDelete });

		await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

		await waitFor(() =>
			expect(onDelete).toHaveBeenCalledExactlyOnceWith(last.versionId, 'turn', last.versionId)
		);
		expect(dialog()).toBeNull();
	});

	it('says what goes along before deleting from an earlier turn', async () => {
		const onDelete = vi.fn(async () => {});
		const first = advice('Lead with the migration.');
		const newest = version('Draft two.');
		const shown = [first, version('Draft one.'), newest];
		const { rerender } = renderTimeline(shown, { onDelete });

		await fireEvent.click(screen.getByRole('button', { name: /Show full conversation/ }));
		await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

		expect(dialog()?.textContent).toContain('This removes 2 versions and 2 later turns');
		expect(onDelete).not.toHaveBeenCalled();

		// One that arrives now is not in what the question said, so not in the answer either.
		await rerender({ conversation: [...shown, version('Draft three.')] });
		// The dialog's own button comes after the timeline's.
		await fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!);

		await waitFor(() =>
			expect(onDelete).toHaveBeenCalledExactlyOnceWith(first.versionId, 'turn', newest.versionId)
		);
	});

	it('deletes nothing when the question is cancelled', async () => {
		const onDelete = vi.fn(async () => {});
		renderTimeline([version('Draft one.')], { onDelete });

		await fireEvent.click(screen.getByRole('button', { name: 'Delete version' }));
		expect(dialog()?.textContent).toContain('This removes 1 version from the conversation.');
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

		await waitFor(() => expect(dialog()).toBeNull());
		expect(onDelete).not.toHaveBeenCalled();
	});
});

describe('ConversationTimeline marks', () => {
	const marked = (...versions: Partial<ConversationEntry>[]) =>
		versions.map((v, i) => turn({ type: 'manual_edit', content: `Text ${i + 1}.`, ...v }));
	const button = (name: string) => screen.queryByRole('button', { name });

	it('marks a draft final, and a final one sent or a draft again', async () => {
		const onMarkVersion = vi.fn(async () => {});
		const [draft] = marked({});
		const { unmount } = renderTimeline([draft], { onMarkVersion });
		expect(button('Mark as sent')).toBeNull();
		await fireEvent.click(button('Mark as final')!);
		expect(onMarkVersion).toHaveBeenLastCalledWith(draft.versionId, 'final');
		unmount();

		renderTimeline([{ ...draft, final: true }], { onMarkVersion });
		expect(screen.getByText('Final')).toBeTruthy();
		await fireEvent.click(button('Mark as sent')!);
		expect(onMarkVersion).toHaveBeenLastCalledWith(draft.versionId, 'sent');
		await waitFor(() => expect(button('Not final')).toHaveProperty('disabled', false));
		await fireEvent.click(button('Not final')!);
		expect(onMarkVersion).toHaveBeenLastCalledWith(draft.versionId, 'draft');
	});

	it('leaves sending an email to its own page', () => {
		renderTimeline(marked({ final: true }), { onMarkVersion: vi.fn(), sentByHand: false });
		expect(button('Mark as sent')).toBeNull();
		expect(button('Not final')).toBeTruthy();
	});

	it('says which version is the text when a newer draft follows it', () => {
		renderTimeline(marked({ final: true }, {}), { onMarkVersion: vi.fn() });
		expect(screen.getByText(/Version 1 is final, so that is your answer now/)).toBeTruthy();
	});

	it('shows a version from a connected app beside the text, and uses it on a click', async () => {
		const onMarkVersion = vi.fn(async () => {});
		const trail = marked({}, {}, { type: 'agent_revision', waiting: true });
		renderTimeline(trail, { onMarkVersion });
		expect(screen.getByText('Waiting for you')).toBeTruthy();
		expect(
			screen.getByText(/A connected app wrote version 3\. Your answer is still version 2/)
		).toBeTruthy();
		// The text it would replace stays in view, and only that one is reviewed.
		expect(screen.getByText('Text 2.')).toBeTruthy();
		expect(screen.queryByText('Text 1.')).toBeNull();
		expect(screen.getAllByRole('button', { name: 'AI review' })).toHaveLength(1);

		await fireEvent.click(button('Use as answer')!);
		expect(onMarkVersion).toHaveBeenLastCalledWith(trail[2].versionId, 'accepted');
	});

	it('says who wrote the version that waits, and goes on from the assistant’s own', () => {
		const trail = marked({}, {}, { type: 'ai_revision', waiting: true, undecided: true });
		const { unmount } = renderTimeline(trail, {
			onMarkVersion: vi.fn(),
			onAskAssistant: vi.fn()
		});
		expect(
			screen.getByText(/Your assistant wrote version 3\. Your answer is still version 2/)
		).toBeTruthy();
		expect(screen.getByText('Text 2.')).toBeTruthy();
		expect(button('Use as answer')).toBeTruthy();
		unmount();

		renderTimeline(trail, { onMarkVersion: vi.fn() });
		expect(screen.getByText(/The AI wrote version 3\./)).toBeTruthy();
	});

	it('hides the assistant’s earlier tries, not what a connected app wrote', () => {
		const own = { type: 'ai_revision' as const, waiting: true, undecided: true };
		renderTimeline(marked({}, own, { type: 'agent_revision', waiting: true }, own), {
			onMarkVersion: vi.fn()
		});
		expect(screen.queryByText('Text 2.')).toBeNull();
		for (const shown of ['Text 1.', 'Text 3.', 'Text 4.']) {
			expect(screen.getByText(shown)).toBeTruthy();
		}
		expect(button('Show full conversation · 1 earlier turn')).toBeTruthy();
	});

	describe('once the application is sent', () => {
		const draft = {
			type: 'agent_revision' as const,
			undecided: true,
			date: new Date('2026-12-20T10:00:00Z')
		};
		const offer = () => screen.queryByText(/is not marked as sent/);
		const props = { applicationSentOn: '2026-12-24' };

		it('offers to mark a draft only an AI wrote', async () => {
			const onMarkVersion = vi.fn(async () => {});
			const trail = marked(draft);
			renderTimeline(trail, { onMarkVersion, ...props });
			expect(offer()).toBeTruthy();
			await fireEvent.click(button('Mark as sent')!);
			expect(onMarkVersion).toHaveBeenLastCalledWith(trail[0].versionId, 'sent');
			await fireEvent.click(button('No')!);
			expect(onMarkVersion).toHaveBeenLastCalledWith(trail[0].versionId, 'unsent');
		});

		it.each([
			['they wrote it', { type: 'manual_edit' as const, undecided: false }, {}],
			['it is marked', { sentOn: '2026-12-24' }, {}],
			['it was written later', { date: new Date('2026-12-26T10:00:00Z') }, {}],
			['the application is not sent', {}, { applicationSentOn: null }],
			['it is an email', {}, { sentByHand: false }]
		])('does not when %s', (_when, version, more) => {
			renderTimeline(marked({ ...draft, ...version }), {
				onMarkVersion: vi.fn(),
				...props,
				...more
			});
			expect(offer()).toBeNull();
		});
	});

	it('adds an edit of the text after a version that waits, instead of deleting it', async () => {
		renderTimeline(marked({}, { type: 'agent_revision', waiting: true }), {
			onMarkVersion: vi.fn()
		});
		await fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
		expect(button('Save & continue here')).toBeNull();
		expect(button('Save')).toBeTruthy();
	});

	it('offers "Use" beside a final text, which stays the text until then', () => {
		const theirs = { type: 'agent_revision' as const, waiting: true, undecided: true };
		renderTimeline(marked({ final: true }, theirs), { onMarkVersion: vi.fn() });
		expect(button('Use as answer')).toBeTruthy();
		expect(screen.getByText(/Your answer is still version 1 until you use it/)).toBeTruthy();
	});

	it('does not offer "Use" beside a sent text, which only a new final changes', () => {
		const theirs = { type: 'agent_revision' as const, waiting: true, undecided: true };
		renderTimeline(marked({ sentOn: '2026-12-24' }, theirs), { onMarkVersion: vi.fn() });
		expect(button('Use as answer')).toBeNull();
		expect(button('Mark as final')).toBeTruthy();
		expect(screen.getByText(/Version 1 is sent, so that is your answer now/)).toBeTruthy();
	});

	it('says that a text is a draft again once the user went on after a final version', () => {
		const said = () => screen.queryByText(/Version 1 was final\. Your answer is version 2 now/);
		const { unmount } = renderTimeline(marked({ wasFinal: true }, {}), { onMarkVersion: vi.fn() });
		expect(said()).toBeTruthy();
		expect(screen.queryByText('Final')).toBeNull();
		unmount();

		renderTimeline(marked({ wasFinal: true }, { final: true }), { onMarkVersion: vi.fn() });
		expect(said()).toBeNull();
	});

	it('keeps a sent version: no delete from there back, and an edit is added after it', async () => {
		renderTimeline(marked({}, { sentOn: '2026-12-24' }, {}), {
			onMarkVersion: vi.fn(),
			onDelete: vi.fn()
		});
		await fireEvent.click(screen.getByRole('button', { name: /Show full conversation/ }));
		expect(screen.getByText(/Sent Dec 24, 2026/)).toBeTruthy();
		const deletes = screen.getAllByRole('button', { name: 'Delete version' });
		expect(deletes.map((b) => (b as HTMLButtonElement).disabled)).toEqual([true, true, false]);

		await fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
		expect(screen.queryByRole('button', { name: 'Save & continue here' })).toBeNull();
	});

	it('shows a story, which has no marks, by the version in use', () => {
		renderTimeline(marked({}, {}), {
			onApplyVersion: vi.fn(),
			currentContent: 'Text 2.',
			applyNoun: 'story'
		});
		expect(screen.getByText('In use')).toBeTruthy();
		expect(button('Mark as final')).toBeNull();
	});
});

describe('ConversationTimeline copy button', () => {
	it('copies the version it is under, as plain text', async () => {
		const writeText = vi.fn(async () => {});
		Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
		renderTimeline([turn({ type: 'manual_edit', content: 'I **led** a team:\n\n- four people' })]);

		await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
		expect(writeText).toHaveBeenCalledWith('I led a team:\n\n- four people');
		await waitFor(() => expect(screen.getByRole('button', { name: 'Copied!' })).toBeTruthy());
		// The check says so: a word beside it would move the header around.
		expect(screen.queryByText('Copied!')).toBeNull();
	});

	it('is the only tool on a first version, which has nothing to compare with', () => {
		renderTimeline([turn({ type: 'manual_edit', content: 'I led a team.' })]);
		expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Show changes' })).toBeNull();
	});

	it.each([
		['many words', 'I led a team of four. '.repeat(40)],
		['many short lines', '- four people\n'.repeat(16)]
	])('comes back below a long text, with %s', (_, content) => {
		renderTimeline([
			turn({ type: 'manual_edit', content: 'I led a team.' }),
			turn({ type: 'manual_edit', content })
		]);
		expect(screen.getAllByRole('button', { name: 'Copy' })).toHaveLength(2);
		expect(screen.getAllByRole('button', { name: 'Show changes' })).toHaveLength(2);
	});

	it('goes away while a version is being edited', async () => {
		renderTimeline([turn({ type: 'manual_edit', content: 'I led a team.' })], {
			onMarkVersion: vi.fn()
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
		expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
	});
});
