import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import NewSiteCard from '../NewSiteCard.svelte';

const site = (address: string) => ({ address: new URL(address), host: new URL(address).hostname });
let answer: object | null;
const asked = vi.fn();

beforeEach(() => {
	vi.useFakeTimers();
	asked.mockClear();
	answer = { name: 'Acme Jobs', description: 'Work for all' };
	vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
		asked(JSON.parse(String(init.body)).address);
		return Response.json({ preview: answer });
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('shows the site once they stop typing, and adds it', async () => {
	const onAdd = vi.fn();
	const { rerender } = render(NewSiteCard, {
		props: { ...site('https://acme.ex/projects'), onAdd }
	});
	await vi.advanceTimersByTimeAsync(300);
	await rerender(site('https://acme.example/projects'));
	await vi.advanceTimersByTimeAsync(600);
	expect(asked.mock.calls).toEqual([['https://acme.example/projects']]);
	expect(screen.getByText('Acme Jobs')).toBeTruthy();
	expect(screen.getByText('Work for all')).toBeTruthy();
	expect(screen.queryByText(/This is the homepage/)).toBeNull();
	await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
	expect(onAdd).toHaveBeenCalledOnce();
});

it('can still add a site that could not be read, and says when it is the homepage', async () => {
	answer = null;
	render(NewSiteCard, { props: { ...site('https://acme.example/'), onAdd: () => {} } });
	await vi.advanceTimersByTimeAsync(600);
	expect(screen.getByText(/We couldn't read this site/)).toBeTruthy();
	expect(screen.getByText(/This is the homepage/)).toBeTruthy();
	expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add' }).disabled).toBe(false);
});

it('says at once what a page of a board we have is imported without', async () => {
	const props = { ...site('https://acme.example/jobs/5'), inList: 'Acme', onAdd: () => {} };
	const { rerender } = render(NewSiteCard, { props: { ...props, hasKeywords: true } });
	// Add works before the lookup is done.
	expect(screen.getByText(/Looking up this site/)).toBeTruthy();
	expect(screen.getByText(/exactly this page, without your keywords, or pick Acme/)).toBeTruthy();
	await rerender({ hasKeywords: false });
	expect(screen.queryByText(/without your keywords/)).toBeNull();
	expect(screen.getByText(/We already have Acme/)).toBeTruthy();
});

it('says that an address with a search in it does not take the keywords', async () => {
	const onAdd = () => {};
	const { rerender } = render(NewSiteCard, {
		props: { ...site('https://acme.example/jobs?q=python'), hasKeywords: true, onAdd }
	});
	expect(screen.getByText(/has a search in it.*without your keywords/)).toBeTruthy();
	await rerender(site('https://acme.example/jobs'));
	expect(screen.queryByText(/without your keywords/)).toBeNull();
});
