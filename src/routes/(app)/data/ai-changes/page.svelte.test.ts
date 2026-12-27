import { describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import ChangesPage from './+page.svelte';

/** The notice after an Apply, which links to what the change made. */

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));
vi.mock('$app/navigation', () => ({ invalidate: vi.fn() }));
vi.mock('#lib/components/live-updates.svelte.ts', () => ({
	watchLive: () => {},
	onLiveChange: () => {},
	announceChange: vi.fn()
}));

const added = {
	id: 501,
	title: 'Add an application',
	source: 'mcp',
	direct: false,
	target: { id: 91, label: 'Engineer at Acme Corp' },
	createdAt: new Date(),
	revertedAt: null as Date | null,
	revertible: false,
	blockedBy: null,
	whereInstead: 'Applications',
	applicantNote: null,
	report: null,
	link: '/applications/91',
	fromRequest: 40,
	changes: []
};

const open = (form: unknown, entry = added) =>
	render(ChangesPage, {
		data: { pending: [], entries: [entry] },
		form
	} as unknown as ComponentProps<typeof ChangesPage>);

describe('after applying a request', () => {
	test('links to the application it added', () => {
		open({ approved: 40 });
		const link = within(screen.getByRole('status')).getByRole('link');
		expect(link.textContent).toContain('Engineer at Acme Corp');
		expect(link.getAttribute('href')).toBe('/applications/91');
	});

	test('shows no notice before an Apply, after a Discard, or once undone', () => {
		open(null);
		open({ rejected: 40 });
		open({ approved: 40 }, { ...added, revertedAt: new Date() });
		expect(screen.queryByRole('status')).toBeNull();
	});
});
