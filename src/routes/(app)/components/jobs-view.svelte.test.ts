import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	jobsView,
	jobsViewHref,
	rememberJobsFilters,
	rememberJobsView,
	restoreJobsView
} from './jobs-view.svelte';

const PROFILE = 1;

function params(): Record<string, string> {
	return Object.fromEntries(new URL(jobsView.href, 'http://x').searchParams);
}

beforeEach(() => {
	vi.restoreAllMocks();
	localStorage.clear();
	rememberJobsView('all', PROFILE);
	restoreJobsView(PROFILE);
});

describe('the remembered job list', () => {
	it('builds a bare view when no filter is picked', () => {
		expect(jobsViewHref('all')).toBe('/jobs');
		expect(jobsViewHref('top')).toBe('/jobs?sort=top');
		expect(jobsViewHref('saved')).toBe('/jobs?status=saved');
	});

	it('brings back the view and the filters after a reload', () => {
		rememberJobsView('top', PROFILE);
		rememberJobsFilters({ workLocation: 'remote,hybrid' }, PROFILE);
		rememberJobsFilters({ pay: 'fit' }, PROFILE);
		restoreJobsView(PROFILE);
		expect(params()).toEqual({ sort: 'top', workLocation: 'remote,hybrid', pay: 'fit' });
	});

	it('leaves out the search text and the params that are not filters', () => {
		rememberJobsFilters({ search: 'react', q: 'react', page: '3', pay: 'fit' }, PROFILE);
		expect(params()).toEqual({ pay: 'fit' });
	});

	it('forgets a filter that is cleared', () => {
		rememberJobsFilters({ workLocation: 'remote', pay: 'fit' }, PROFILE);
		rememberJobsFilters({ workLocation: '', pay: '' }, PROFILE);
		restoreJobsView(PROFILE);
		expect(jobsView.href).toBe('/jobs');
	});

	it('drops a score threshold on Top matches, and keeps the rest', () => {
		rememberJobsFilters({ minScore: '70', pay: 'fit' }, PROFILE);
		rememberJobsView('top', PROFILE);
		rememberJobsView('all', PROFILE);
		expect(params()).toEqual({ pay: 'fit' });
	});

	it('keeps the filters of two profiles apart', () => {
		rememberJobsFilters({ workLocation: 'remote' }, PROFILE);
		restoreJobsView(2);
		expect(params()).toEqual({});
		restoreJobsView(PROFILE);
		expect(params()).toEqual({ workLocation: 'remote' });
	});

	it('does not wipe stored filters when the page remembers before the sidebar restores', () => {
		rememberJobsFilters({ workLocation: 'remote' }, PROFILE);
		// A fresh load: nothing restored yet, storage holds the filters.
		const stored = localStorage.getItem(`sjs.jobs.filters.${PROFILE}`)!;
		restoreJobsView(undefined);
		localStorage.setItem(`sjs.jobs.filters.${PROFILE}`, stored);
		rememberJobsView('top', PROFILE);
		restoreJobsView(PROFILE);
		expect(params()).toEqual({ sort: 'top', workLocation: 'remote' });
	});

	it('opens a plain list when storage holds junk', () => {
		localStorage.setItem(`sjs.jobs.filters.${PROFILE}`, '{nope');
		restoreJobsView(PROFILE);
		expect(jobsView.href).toBe('/jobs');
		localStorage.setItem(`sjs.jobs.filters.${PROFILE}`, '{"pay":5,"status":"saved"}');
		restoreJobsView(PROFILE);
		expect(jobsView.href).toBe('/jobs');
	});

	it('still follows the picks of this visit when storage is blocked', () => {
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('blocked');
		});
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('blocked');
		});
		rememberJobsFilters({ workLocation: 'remote' }, PROFILE);
		rememberJobsFilters({ pay: 'fit' }, PROFILE);
		expect(params()).toEqual({ workLocation: 'remote', pay: 'fit' });
	});
});
