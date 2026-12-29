import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import ActivityPage from './+page.svelte';

const { arrival } = vi.hoisted(() => ({ arrival: { hash: '' } }));

vi.mock('$app/navigation', () => ({
	afterNavigate: (arrived: (navigation: unknown) => void) =>
		arrived({ to: { url: new URL(`http://localhost/applications/16/activity${arrival.hash}`) } }),
	refreshAll: vi.fn()
}));

const record = (id: number, record_type = 'transcript') => ({
	id,
	record_type,
	title: `Entry ${id}`,
	event_date: '2026-09-14',
	date_created: new Date('2026-09-14T10:00:00Z'),
	contacts: [],
	step: null,
	file_id: null,
	file: null,
	extraction_status: 'none'
});

// The page's own `PageData` carries the whole layout tree; it reads this.
const props = (records: ReturnType<typeof record>[]) => ({
	data: {
		application: { id: 16, application_records: records, application_status_logs: [] },
		people: [],
		today: '2026-09-20',
		recordContent: Object.fromEntries(records.map((r) => [r.id, `Full text ${r.id}`])),
		recordGists: { 1: 'What the call was about' }
	} as never,
	form: null
});

const row = (id: number) => screen.getByRole('button', { name: new RegExp(`Entry ${id}`) });

beforeEach(() => {
	arrival.hash = '';
});

describe('application activity page', () => {
	test('a closed entry says what it is about, and opens on a click', async () => {
		render(ActivityPage, { props: props([record(1)]) });
		expect(row(1).textContent).toContain('What the call was about');
		expect(screen.queryByText('Full text 1')).toBeNull();

		await fireEvent.click(row(1));
		expect(screen.getByText('Full text 1')).toBeTruthy();
		expect(screen.getByText('Summary written by AI')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();

		await fireEvent.click(row(1));
		expect(screen.queryByText('Full text 1')).toBeNull();
	});

	test('a link to an entry arrives with that entry open, and only that one', () => {
		arrival.hash = '#r2';
		render(ActivityPage, { props: props([record(1), record(2)]) });
		expect(row(2).getAttribute('aria-expanded')).toBe('true');
		expect(row(1).getAttribute('aria-expanded')).toBe('false');
	});

	test('the type filter is there from ten entries on', () => {
		const some = (n: number) =>
			Array.from({ length: n }, (_, i) => record(i + 1, i % 2 ? 'message' : 'transcript'));
		const { unmount } = render(ActivityPage, { props: props(some(9)) });
		expect(screen.queryByRole('button', { name: 'Message' })).toBeNull();
		unmount();
		render(ActivityPage, { props: props(some(10)) });
		expect(screen.getByRole('button', { name: 'Message' })).toBeTruthy();
	});
});
