import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	jobsView,
	jobsViewHref,
	jobsViewOf,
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
	rememberJobsView('all');
	restoreJobsView(PROFILE);
});

describe('the remembered job list', () => {
	it('builds a bare view when no filter is picked', () => {
		expect(jobsViewHref('all')).toBe('/jobs');
		expect(jobsViewHref('top')).toBe('/jobs?sort=top');
		expect(jobsViewHref('saved')).toBe('/jobs?status=saved');
	});

	it('puts the jobs marked Not interested in the view they were left out of', () => {
		expect(jobsViewOf('rejected', 'top')).toBe('top');
		expect(jobsViewOf('rejected', '')).toBe('all');
		expect(jobsViewOf('saved', '')).toBe('saved');
		expect(jobsViewOf('saved,rejected', '')).toBeNull();
	});

	it('ignores a remembered view that is no longer a tab', () => {
		rememberJobsView('top');
		localStorage.setItem('sjs.jobs.view', 'rejected');
		restoreJobsView(PROFILE);
		expect(jobsView.href).toBe('/jobs?sort=top');
	});

	it('brings back the view and the filters after a reload', () => {
		rememberJobsView('top');
		rememberJobsFilters('top', { workLocation: 'remote,hybrid' }, PROFILE);
		rememberJobsFilters('top', { pay: 'fit' }, PROFILE);
		restoreJobsView(PROFILE);
		expect(params()).toEqual({ sort: 'top', workLocation: 'remote,hybrid', pay: 'fit' });
	});

	it('leaves out the search text and the params that are not filters', () => {
		rememberJobsFilters('all', { search: 'react', q: 'react', page: '3', pay: 'fit' }, PROFILE);
		expect(params()).toEqual({ pay: 'fit' });
	});

	it('forgets a filter that is cleared', () => {
		rememberJobsFilters('all', { workLocation: 'remote', pay: 'fit' }, PROFILE);
		rememberJobsFilters('all', { workLocation: '', pay: '' }, PROFILE);
		restoreJobsView(PROFILE);
		expect(jobsView.href).toBe('/jobs');
	});

	it('keeps the filters of each view apart', () => {
		rememberJobsFilters('top', { workLocation: 'remote' }, PROFILE);
		rememberJobsFilters('all', { minScore: '70' }, PROFILE);
		restoreJobsView(PROFILE);
		expect(jobsView.tabHref('top', '')).toBe('/jobs?sort=top&workLocation=remote');
		expect(jobsView.tabHref('all', '')).toBe('/jobs?minScore=70');
		expect(jobsView.tabHref('saved', '')).toBe('/jobs?status=saved');
		rememberJobsView('saved');
		expect(jobsView.href).toBe('/jobs?status=saved');
	});

	it('clears only the view it is asked to', () => {
		rememberJobsFilters('top', { workLocation: 'remote' }, PROFILE);
		rememberJobsFilters('all', { workLocation: 'hybrid' }, PROFILE);
		rememberJobsFilters('all', { workLocation: '' }, PROFILE);
		expect(jobsView.tabHref('all', '')).toBe('/jobs');
		expect(jobsView.tabHref('top', '')).toBe('/jobs?sort=top&workLocation=remote');
	});

	it('carries the search under way to another view, and does not remember it', () => {
		expect(jobsView.tabHref('saved', 'c++ & go')).toBe('/jobs?status=saved&q=c%2B%2B+%26+go');
		expect(jobsView.tabHref('saved', '')).toBe('/jobs?status=saved');
	});

	it('keeps the filters of two profiles apart', () => {
		rememberJobsFilters('all', { workLocation: 'remote' }, PROFILE);
		restoreJobsView(2);
		expect(params()).toEqual({});
		restoreJobsView(PROFILE);
		expect(params()).toEqual({ workLocation: 'remote' });
	});

	it('keeps what another browser tab picked since', () => {
		rememberJobsFilters('all', { workLocation: 'remote' }, PROFILE);
		localStorage.setItem(
			`sjs.jobs.filters.${PROFILE}`,
			JSON.stringify({ all: { workLocation: 'remote' }, saved: { platform: '3' } })
		);
		rememberJobsFilters('all', { pay: 'fit' }, PROFILE);
		expect(jobsView.tabHref('saved', '')).toBe('/jobs?status=saved&platform=3');
		expect(params()).toEqual({ workLocation: 'remote', pay: 'fit' });
	});

	it('opens a plain list when storage holds junk', () => {
		localStorage.setItem(`sjs.jobs.filters.${PROFILE}`, '{nope');
		restoreJobsView(PROFILE);
		expect(jobsView.href).toBe('/jobs');
		localStorage.setItem(
			`sjs.jobs.filters.${PROFILE}`,
			'{"all":{"pay":5,"status":"saved"},"top":7}'
		);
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
		rememberJobsFilters('all', { workLocation: 'remote' }, PROFILE);
		rememberJobsFilters('all', { pay: 'fit' }, PROFILE);
		expect(params()).toEqual({ workLocation: 'remote', pay: 'fit' });
	});
});
