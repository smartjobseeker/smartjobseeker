/** An admin sees what a check found, and can save only what differs from the site's row. */
import { render, screen } from '@testing-library/svelte';
import { describe, expect, test } from 'vitest';
import type { SiteCheck, SiteSettings } from '#lib/job-platforms/site-check.ts';
import SiteCheckResult from './SiteCheckResult.svelte';

const check: SiteCheck = {
	page_url: 'https://board.example.com/jobs',
	access: 'open',
	signed_in: false,
	sign_in_url: null,
	keywords: true,
	location: false,
	filters: {
		work_location: {
			values: { remote: 'found', hybrid: 'missing', onsite: 'missing' },
			called: { remote: 'Fully Remote' }
		},
		sort_by: { values: { newest: 'unknown' }, called: {}, why: 'Nothing was recognised' }
	}
};
const site = (work_location?: string[]): SiteSettings => ({
	sign_in_first: false,
	login_page_url: null,
	unsupported_filters: work_location ? { work_location } : {}
});
const saveButton = () => screen.queryByRole('button', { name: /Save these/ });

describe('SiteCheckResult', () => {
	test('shows what was found, by the name the site uses, and why something is not known', () => {
		render(SiteCheckResult, { check, runId: 7, site: site() });
		expect(screen.getByText('Opens without signing in')).toBeTruthy();
		expect(screen.getByText(/Fully Remote/)).toBeTruthy();
		expect(screen.getByText('Nothing was recognised.')).toBeTruthy();
	});

	test('offers to save what is different', () => {
		render(SiteCheckResult, { check, runId: 7, site: site() });
		expect(screen.getByText(/Not on this site: Work location, Hybrid/)).toBeTruthy();
		expect(saveButton()).toBeTruthy();
	});

	test('offers nothing when the site says all of it, or is not known here', () => {
		const { unmount } = render(SiteCheckResult, {
			check,
			runId: 7,
			site: site(['hybrid', 'onsite'])
		});
		expect(saveButton()).toBeNull();
		unmount();
		render(SiteCheckResult, { check, runId: 7 });
		expect(saveButton()).toBeNull();
	});
});
