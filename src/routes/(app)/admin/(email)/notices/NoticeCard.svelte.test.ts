/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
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
