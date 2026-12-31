/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import NoticeCard from './NoticeCard.svelte';

type Notice = Parameters<typeof render<typeof NoticeCard>>[1] extends infer P ? P : never;

const notice = (over: Record<string, unknown>) => ({
	key: 'n',
	subject: 'A change',
	text: 'Hi',
	appTitle: 'Title',
	appMessage: 'Msg',
	status: 'waiting',
	waits: ['Older versions'],
	reached: 0,
	left: 3,
	unconfirmed: 0,
	others: true,
	demo: 0,
	unreachable: 0,
	failed: [],
	approvedAt: null,
	liveAt: null,
	...over
});

const buttons = (over: Record<string, unknown>) => {
	const { unmount } = render(NoticeCard, { notice: notice(over), result: null } as Notice);
	const names = screen.getAllByRole('button').map((button) => button.textContent?.trim());
	unmount();
	return names;
};

describe('the buttons of a message to everyone', () => {
	it.each([
		['waiting', {}, ['Save', 'Send a test to me', 'Send to 3 people']],
		[
			'waiting, with nobody else to tell',
			{ left: 1, others: false },
			['Save', 'Send a test to me', 'Send to 1 person', 'Put it live']
		],
		[
			'not everyone has it',
			{ status: 'partly', reached: 2, left: 1 },
			['Send to 1 person', 'Put it live']
		],
		['nobody could be reached', { status: 'partly' }, ['Send to 3 people']],
		['sent', { status: 'sent', reached: 3, left: 0 }, ['Put it live']],
		['sent, and nothing waits', { status: 'sent', reached: 3, left: 0, waits: [] }, []]
	])('%s', (_case, over, expected) => {
		if (expected.length === 0) {
			render(NoticeCard, { notice: notice(over), result: null } as Notice);
			expect(screen.queryAllByRole('button')).toEqual([]);
			return;
		}
		expect(buttons(over)).toEqual(expected);
	});
});

describe('a button that sends or starts something', () => {
	it.each([
		['Send a test to me', 'Send test', '?/test', {}],
		['Send to 3 people', 'Send', '?/send', {}],
		['Put it live', 'Put it live', '?/live', { status: 'sent', reached: 3, left: 0 }]
	])('%s asks first', async (name, confirm, action, over) => {
		const pressed: (string | null | undefined)[] = [];
		const submit = vi
			.spyOn(HTMLFormElement.prototype, 'requestSubmit')
			.mockImplementation((button) => void pressed.push(button?.getAttribute('formaction')));
		render(NoticeCard, { notice: notice(over), result: null } as Notice);

		await fireEvent.click(screen.getByRole('button', { name }));
		expect(pressed).toEqual([]);
		await fireEvent.click(screen.getAllByRole('button', { name: confirm }).at(-1)!);
		expect(pressed).toEqual([action]);
		submit.mockRestore();
	});
});
