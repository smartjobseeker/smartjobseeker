/**
 * Browser E2E tests — full browser automation against the live dev server.
 *
 * These tests connect to the Chrome Docker container via CDP and interact
 * with the app like a real user would.
 *
 * Prerequisites:
 *   1. Docker dev stack running (npm start from cloud/)
 *   2. Test user seeded (alex.morgan@example.com / testpassword123)
 *
 * Run: npm run test:e2e
 */

import { describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';

// ============================================================================
// Login flow
// ============================================================================

describe('login flow', () => {
	const b = useBrowser();

	it('shows the login page with form fields', async () => {
		await b.page.goto('/login');
		await b.page.waitForLoadState('networkidle');
		const heading = await b.page.locator('h2').textContent();
		expect(heading?.toLowerCase()).toContain('sign in');
		expect(await b.page.locator('#email').isVisible()).toBe(true);
		expect(await b.page.locator('#password').isVisible()).toBe(true);
	});

	it('rejects invalid credentials', async () => {
		await b.page.goto('/login');
		await b.page.locator('#email').fill('wrong@example.com');
		await b.page.locator('#password').fill('wrongpassword');
		await b.page.getByRole('button', { name: 'Sign in' }).click();
		await b.page.waitForTimeout(1000);
		expect(b.page.url()).toContain('/login');
	});

	it('logs in with valid credentials and lands on dashboard', async () => {
		await loginViaUI(b.page);
		expect(b.page.url()).toContain('/home');
		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Overview');
	});
});

// ============================================================================
// Dashboard
// ============================================================================

describe('dashboard', () => {
	const b = useBrowser();

	it('shows the overview heading and sidebar navigation', async () => {
		await loginViaUI(b.page);
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Overview');

		// Sidebar has the main nav sections
		const sidebarText = await b.page.locator('aside, nav').first().textContent();
		expect(sidebarText).toContain('Job Search');
		expect(sidebarText).toContain('Profile');
	});

	it('shows billing plan info in sidebar', async () => {
		const planLink = b.page.locator('a[href="/billing"]').first();
		expect(await planLink.isVisible()).toBe(true);
		const planText = await planLink.textContent();
		expect(planText?.toLowerCase()).toContain('plan');
	});
});

// ============================================================================
// Profile creation
// ============================================================================

describe('profile creation page', () => {
	const b = useBrowser();

	it('shows create profile heading and upload form', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/profile/create');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Create Your Profile');
	});

	it('has file upload area and manual entry option', async () => {
		const uploadBtn = b.page.getByRole('button', { name: /upload.*parse/i });
		expect(await uploadBtn.isVisible()).toBe(true);

		const manualBtn = b.page.getByRole('button', { name: /skip to manual/i });
		expect(await manualBtn.isVisible()).toBe(true);
	});

	it('shows profile form when clicking skip to manual', async () => {
		await b.page.getByRole('button', { name: /skip to manual/i }).click();
		await b.page.waitForTimeout(500);

		// Should show full profile form with create button
		const createBtn = b.page.getByRole('button', { name: /create profile/i });
		expect(await createBtn.isVisible()).toBe(true);
		// Should have form sections
		const basicInfo = b.page.getByRole('button', {
			name: /basic information/i
		});
		expect(await basicInfo.isVisible()).toBe(true);
	});
});

// ============================================================================
// Profile creation flow (create → verify → edit → sub-pages → delete)
// ============================================================================

describe('profile creation flow', () => {
	const b = useBrowser();
	const profileName = `E2E Test ${Date.now()}`;
	let profileId: string | null = null;

	it('creates a profile via manual entry', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/profile/create');
		await b.page.waitForLoadState('networkidle');

		// Switch to manual entry form (basic info section is already expanded)
		await b.page.getByRole('button', { name: /skip to manual/i }).click();
		await b.page.waitForTimeout(1000);

		// Fill required field: Full Name (first text input)
		await b.page.locator('input[type="text"]').first().fill(profileName);

		// Fill optional: Professional Title (second text input)
		await b.page.locator('input[type="text"]').nth(1).fill('Senior QA Engineer');

		// Submit and wait for the redirect to the new profile's start page
		await b.page.getByRole('button', { name: /create profile/i }).click();
		await b.page.waitForURL(/\/profile\/start\?profile=\d+/, { timeout: 15000 });

		// Extract profile ID from redirect URL
		const match = b.page.url().match(/profile=(\d+)/);
		profileId = match?.[1] ?? null;
		expect(profileId).toBeTruthy();

		await b.page.goto(`/home?profile=${profileId}`);
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Overview');
	});

	it('shows the new profile in the edit page', async () => {
		// First ensure the new profile is selected via URL param
		await b.page.goto(`/home?profile=${profileId}`);
		await b.page.waitForLoadState('networkidle');

		await b.page.goto('/profile/edit');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Basic Info');

		// Verify saved name (first text input on edit page)
		const nameValue = await b.page.locator('input[type="text"]').first().inputValue();
		expect(nameValue).toBe(profileName);
	});

	it('shows work experience page with add button', async () => {
		await b.page.goto('/profile/work-experience');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Work Experience');

		const addBtn = b.page.getByRole('button', { name: /add.*experience/i });
		expect(await addBtn.isVisible()).toBe(true);
	});

	it('shows education page with add button', async () => {
		await b.page.goto('/profile/education');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Education');

		const addBtn = b.page.getByRole('button', { name: /add.*education/i });
		expect(await addBtn.isVisible()).toBe(true);
	});

	it('shows skills page with add categories', async () => {
		await b.page.goto('/profile/skills');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Skills');

		const addBtn = b.page.getByRole('button', { name: /add category/i });
		expect(await addBtn.isVisible()).toBe(true);
	});

	it('shows languages page', async () => {
		await b.page.goto('/profile/languages');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Languages');
	});

	it('deletes the open profile from Account, and the menu moves to another', async () => {
		// First ensure the test profile is selected
		await b.page.goto(`/home?profile=${profileId}`);
		await b.page.waitForLoadState('networkidle');

		await b.page.goto('/settings/profiles');
		await b.page.waitForLoadState('networkidle');
		const menu = b.page.locator('header').getByRole('button', { name: profileName });
		expect(await menu.isVisible()).toBe(true);
		await b.page.getByRole('button', { name: `Options for ${profileName}` }).click();
		await b.page.getByRole('link', { name: `Delete ${profileName}` }).click();

		// Type the profile name in the confirmation input
		const confirmInput = b.page.locator('input[placeholder="Enter profile name to confirm"]');
		await confirmInput.fill(profileName);

		// Click "Delete this profile" (enabled after name matches)
		await b.page.getByRole('button', { name: /delete this profile/i }).click();
		await b.page.waitForTimeout(500);

		// Click "Yes, delete permanently" in the final confirmation
		const finalDelete = b.page.getByRole('button', {
			name: /yes.*delete permanently/i
		});
		await finalDelete.click();

		// Back to the list, without it, and the menu shows the profile that is open now
		await b.page.waitForURL('**/settings/profiles**', { timeout: 10000 });
		await b.page
			.getByRole('listitem')
			.filter({ hasText: profileName })
			.waitFor({ state: 'detached' });
		await menu.waitFor({ state: 'detached' });
	});
});

// ============================================================================
// Jobs page
// ============================================================================

describe('jobs page', () => {
	const b = useBrowser();

	it('shows jobs heading and search bar', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/jobs');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toContain('Jobs');

		const searchInput = b.page.locator('input[placeholder*="earch"]');
		expect(await searchInput.isVisible()).toBe(true);
	});

	it('can type in search bar', async () => {
		const searchInput = b.page.locator('input[placeholder*="earch"]');
		await searchInput.fill('software engineer');
		expect(await searchInput.inputValue()).toBe('software engineer');
	});

	it('can clear search bar', async () => {
		const searchInput = b.page.locator('input[placeholder*="earch"]');
		await searchInput.fill('test query');

		await b.page.getByRole('button', { name: 'Clear search' }).click();
		expect(await searchInput.inputValue()).toBe('');
	});
});

// ============================================================================
// Billing page
// ============================================================================

describe('billing page', () => {
	const b = useBrowser();

	it('shows plan and usage heading', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/billing');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toContain('Plan');
	});

	it('displays current plan info', async () => {
		const pageText = await b.page.textContent('main');
		// Should show some plan-related content
		expect(pageText?.toLowerCase()).toMatch(/explorer|seeker|hunter|contractor|free/);
	});

	it('shows available plans', async () => {
		// Look for plan upgrade/downgrade buttons or plan names
		const pageText = await b.page.textContent('main');
		expect(pageText).toContain('Explorer');
	});
});

// ============================================================================
// Contacts page
// ============================================================================

describe('contacts page', () => {
	const b = useBrowser();

	it('shows contacts heading', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/contacts');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Contacts');
	});

	it('has add contact button', async () => {
		const addBtn = b.page.getByRole('button', { name: /add contact/i });
		expect(await addBtn.isVisible()).toBe(true);
	});

	it('shows email input when clicking add contact', async () => {
		await b.page.getByRole('button', { name: /add contact/i }).click();
		await b.page.waitForTimeout(500);

		const emailInput = b.page.locator('input[type="email"]');
		expect(await emailInput.isVisible()).toBe(true);
	});

	it('can close the add contact form', async () => {
		// "Add Contact" becomes "Cancel" when form is open
		await b.page.getByRole('button', { name: /cancel/i }).click();
		await b.page.waitForTimeout(500);

		const emailInput = b.page.locator('input[type="email"]');
		expect(await emailInput.isVisible()).toBe(false);
	});
});

// ============================================================================
// Export / Import page
// ============================================================================

describe('export/import page', () => {
	const b = useBrowser();

	it('shows import & export heading', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/export/import');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toContain('Import');
	});
});

// ============================================================================
// Settings page
// ============================================================================

describe('settings page', () => {
	const b = useBrowser();

	it('shows settings heading', async () => {
		await loginViaUI(b.page);
		// /export/settings is a 301 to /data/settings, which deletes the profile it
		// is given and without one goes to the list under Account.
		await b.page.goto('/export/settings');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Account');
	});
});

// ============================================================================
// Sidebar navigation via clicks
// ============================================================================

describe('sidebar navigation', () => {
	const b = useBrowser();

	it('navigates via sidebar section links', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/jobs');
		await b.page.waitForLoadState('networkidle');

		// Navigate back to Overview
		await b.page.locator('aside a').filter({ hasText: 'Overview' }).click();
		await b.page.waitForURL('**/home', { timeout: 5000 });
		expect(b.page.url()).toMatch(/\/home$/);

		// Navigate to billing via plan link
		await b.page.locator('aside a[href="/billing"]').first().click();
		await b.page.waitForURL('**/billing', { timeout: 5000 });
		expect(b.page.url()).toContain('/billing');
	});

	it('expands Job Search and navigates to sub-pages', async () => {
		// Ensure Job Search section is expanded (click if the "Jobs" link is not visible)
		const jobsLink = b.page.locator('aside a').filter({
			hasText: /^\s*Jobs\s*$/
		});
		if (!(await jobsLink.isVisible({ timeout: 500 }).catch(() => false))) {
			await b.page.locator('aside button').filter({ hasText: 'Job Search' }).click();
			await b.page.waitForTimeout(300);
		}

		// The link opens the list on the view used last, so it may carry a query.
		await jobsLink.click();
		await b.page.waitForURL(/\/jobs(\?.*)?$/, { timeout: 5000 });
		expect(b.page.url()).toContain('/jobs');
	});

	it('expands Applying and navigates to applications', async () => {
		const appLink = b.page.locator('aside a').filter({
			hasText: 'Applications'
		});
		if (!(await appLink.isVisible({ timeout: 500 }).catch(() => false))) {
			await b.page.locator('aside button').filter({ hasText: 'Applying' }).click();
			await b.page.waitForTimeout(300);
		}

		await appLink.click();
		await b.page.waitForURL('**/applications/**', { timeout: 5000 });
		expect(b.page.url()).toContain('/applications');
	});

	it('expands Profile and navigates to profile data', async () => {
		const profileLink = b.page.locator('aside a').filter({
			hasText: 'Profile Data'
		});
		if (!(await profileLink.isVisible({ timeout: 500 }).catch(() => false))) {
			await b.page.locator('aside button').filter({ hasText: 'Profile' }).click();
			await b.page.waitForTimeout(300);
		}

		await profileLink.click();
		await b.page.waitForURL('**/profile/edit', { timeout: 5000 });
		expect(b.page.url()).toContain('/profile/edit');
	});

	it('expands Settings and navigates to import', async () => {
		const importLink = b.page.locator('aside a').filter({
			hasText: 'Import & Export'
		});
		if (!(await importLink.isVisible({ timeout: 500 }).catch(() => false))) {
			await b.page
				.locator('aside button')
				.filter({
					hasText: 'Settings'
				})
				.click();
			await b.page.waitForTimeout(300);
		}

		await importLink.click();
		await b.page.waitForURL('**/data/profile-import', { timeout: 5000 });
		expect(b.page.url()).toContain('/data/profile-import');
	});
});

// ============================================================================
// Feedback form
// ============================================================================

describe('feedback form', () => {
	const b = useBrowser();

	it('opens feedback widget from sidebar', async () => {
		await loginViaUI(b.page);
		await b.page.waitForLoadState('networkidle');

		await b.page.getByRole('button', { name: /send feedback/i }).click();
		await b.page.waitForTimeout(500);

		// Feedback widget should appear with textarea
		const textarea = b.page.locator('textarea[placeholder*="mind"]');
		expect(await textarea.isVisible()).toBe(true);
	});

	it('shows category buttons', async () => {
		for (const category of ['Bug', 'Feature', 'Question']) {
			const btn = b.page.getByRole('button', { name: category });
			expect(await btn.isVisible(), `${category} button`).toBe(true);
		}
	});

	it('can select a category and type a message', async () => {
		await b.page.getByRole('button', { name: 'Bug' }).click();
		await b.page.locator('textarea[placeholder*="mind"]').fill('E2E test feedback');

		// Send button should be visible
		const sendBtn = b.page.getByRole('button', { name: /^send$/i });
		expect(await sendBtn.isVisible()).toBe(true);
	});

	it('submits feedback and shows success', async () => {
		await b.page.getByRole('button', { name: /^send$/i }).click();
		await b.page.waitForTimeout(2000);

		// Should show success message
		const successText = b.page.locator('text=Thanks for your feedback');
		expect(await successText.isVisible({ timeout: 5000 })).toBe(true);
	});
});

// ============================================================================
// Theme switching
// ============================================================================

describe('theme switching', () => {
	const b = useBrowser();

	it('opens user menu and shows theme toggle', async () => {
		await loginViaUI(b.page);
		await b.page.waitForLoadState('networkidle');

		// Click the avatar button (last button in header)
		await b.page.locator('header button').last().click();
		await b.page.waitForTimeout(300);

		// Theme button should be visible in dropdown
		const themeBtn = b.page.getByRole('button', { name: /^theme/i });
		expect(await themeBtn.isVisible()).toBe(true);
	});

	it('cycles through all three themes', async () => {
		const themes: string[] = [];

		// Click theme 3 times to cycle through all states
		for (let i = 0; i < 3; i++) {
			// Open dropdown if closed
			const themeBtn = b.page.getByRole('button', { name: /^theme/i });
			if (!(await themeBtn.isVisible({ timeout: 500 }).catch(() => false))) {
				await b.page.locator('header button').last().click();
				await b.page.waitForTimeout(300);
			}

			await b.page.getByRole('button', { name: /^theme/i }).click();
			await b.page.waitForTimeout(300);

			const cookies = await b.context.cookies();
			const theme = cookies.find((c) => c.name === 'theme')?.value ?? '';
			themes.push(theme);
		}

		// Should have cycled through 3 distinct values (light, dark, auto in some order)
		expect(new Set(themes).size).toBe(3);
		expect(themes).toContain('light');
		expect(themes).toContain('dark');
		expect(themes).toContain('auto');
	});

	it('persists theme after page reload', async () => {
		// Get current theme class
		const classBefore = await b.page.locator('html').getAttribute('class');

		await b.page.reload();
		await b.page.waitForLoadState('networkidle');

		const classAfter = await b.page.locator('html').getAttribute('class');
		expect(classAfter).toBe(classBefore);
	});
});

// ============================================================================
// Applications pages
// ============================================================================

describe('applications pages', () => {
	const b = useBrowser();

	it('shows the applications heading', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/applications/active');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Applications');
	});

	it('shows salary prep page', async () => {
		await b.page.goto('/applications/salary');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Salary Prep');
	});
});

// ============================================================================
// Job detail page
// ============================================================================

describe('job detail page', () => {
	const b = useBrowser();

	it('navigates to a job detail from the jobs list', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/jobs');
		await b.page.waitForLoadState('networkidle');

		// The first job's own link: the page and each card's score link to the
		// Job Preferences too, which also starts with /jobs/.
		const jobLink = b.page
			.locator('main [data-job-id] a[href^="/jobs/"]:not([href^="/jobs/import/"])')
			.first();
		await jobLink.waitFor({ timeout: 15000 });

		const href = await jobLink.getAttribute('href');
		await jobLink.click();
		await b.page.waitForURL(`**${href}`, { timeout: 5000 });

		const heading = await b.page.locator('h1').first().textContent();
		expect(['Saved Job', 'Job Match', 'Job Details']).toContain(heading?.trim());
	});

	it('shows save button and job content', async () => {
		const saveBtn = b.page.getByRole('button', { name: /^save$/i });
		expect(await saveBtn.isVisible()).toBe(true);

		// The posting itself, not an error page or an empty shell. The test
		// user sees only the jobs its profile holds, and those are short made-up
		// postings: the bar is what tells a rendered job from a page without one.
		const mainText = await b.page.locator('main').textContent();
		expect(mainText!.length).toBeGreaterThan(300);
	});
});

// ============================================================================
// Profile edit and save
// ============================================================================

describe('profile edit and save', () => {
	const b = useBrowser();
	const testTitle = `E2E Title ${Date.now()}`;
	let originalTitle = '';

	// Professional Title renders via TranslatableField, which labels itself with a
	// plain <span> (no `for`/`id`), so there is nothing to match by role or label.
	// The placeholder is the only stable hook.
	const titleInput = () => b.page.locator('input[placeholder="e.g., Senior Software Engineer"]');

	/**
	 * Type into the title, the way a person does.
	 *
	 * `fill()` alone is not enough: the card's autoSaveField is created with
	 * `armOnInteraction: true`, and `src/lib/actions/arm-on.ts` arms on
	 * `pointerdown`/`keydown` only — it excludes `input` on purpose, because form
	 * restoration and autofill both surface as `input` and must not be persisted
	 * as if they were typed. `fill()` dispatches exactly that one excluded event,
	 * so an unclicked field absorbs the value as its new baseline and never
	 * saves, and the "Saved" pill this suite waits for never appears. Click
	 * first, which is what arms it for a real user too.
	 */
	async function typeTitle(value: string) {
		await titleInput().click();
		await titleInput().fill(value);
	}

	/**
	 * About you auto-saves on a 700ms debounce — there is no Save button. Blur to
	 * flush the pending save, then wait for the indicator to settle.
	 */
	async function saveAndReload() {
		await titleInput().blur();
		await b.page.getByText('Saved', { exact: true }).first().waitFor({
			timeout: 10000
		});
		await b.page.reload();
		await b.page.waitForLoadState('networkidle');
	}

	it('loads the edit page with profile data', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/profile/edit');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toBe('Basic Info');

		// Name should be filled
		const nameValue = await b.page.locator('#name').inputValue();
		expect(nameValue).toBeTruthy();
	});

	it('can edit and save the professional title', async () => {
		await b.page.goto('/profile/about');
		await b.page.waitForLoadState('networkidle');
		originalTitle = await titleInput().inputValue();

		await typeTitle(testTitle);
		await saveAndReload();

		expect(await titleInput().inputValue()).toBe(testTitle);
	});

	it('restores the original title', async () => {
		await typeTitle(originalTitle);
		await saveAndReload();

		expect(await titleInput().inputValue()).toBe(originalTitle);
	});
});

// ============================================================================
// Navigation between pages
// ============================================================================

describe('cross-page navigation', () => {
	const b = useBrowser();

	it('can navigate through all main sections', async () => {
		await loginViaUI(b.page);

		const routes = [
			{ path: '/home', heading: 'Overview' },
			{ path: '/jobs', heading: 'Jobs' },
			{ path: '/applications/active', heading: 'Applications' },
			{ path: '/billing', heading: 'Plan' },
			{ path: '/contacts', heading: 'Contacts' },
			{ path: '/export/import', heading: 'Import' },
			{ path: '/export/settings', heading: 'Settings' },
			{ path: '/profile/create', heading: 'Create' }
		];

		for (const route of routes) {
			await b.page.goto(route.path);
			await b.page.waitForLoadState('networkidle');
			const heading = await b.page.locator('h1').first().textContent();
			expect(heading?.trim().toLowerCase(), `${route.path} heading`).toContain(
				route.heading.toLowerCase()
			);
		}
	});
});

// ============================================================================
// Password reset (forgot password)
// ============================================================================

describe('password reset', () => {
	const b = useBrowser();

	it('shows the reset password form', async () => {
		await b.page.goto('/forgot-password');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h2').first().textContent();
		expect(heading?.toLowerCase()).toContain('reset');

		expect(await b.page.locator('#email').isVisible()).toBe(true);
		const submitBtn = b.page.getByRole('button', { name: /send reset link/i });
		expect(await submitBtn.isVisible()).toBe(true);
	});

	it('has a back to sign in link', async () => {
		const backLink = b.page.locator('a').filter({ hasText: /sign in/i });
		expect(await backLink.isVisible()).toBe(true);
		const href = await backLink.getAttribute('href');
		expect(href).toContain('/login');
	});

	it('submits and shows confirmation message', async () => {
		await b.page.locator('#email').fill('alex.morgan@example.com');
		await b.page.getByRole('button', { name: /send reset link/i }).click();

		// Wait for "Check your inbox" confirmation (email sending may take a few seconds)
		await b.page.getByText('Check your inbox').waitFor({ timeout: 15000 });
	});
});

// ============================================================================
// Signup redirect
// ============================================================================

describe('signup redirect', () => {
	const b = useBrowser();

	it('redirects /signup to /login', async () => {
		await b.page.goto('/signup');
		await b.page.waitForLoadState('networkidle');

		expect(b.page.url()).toContain('/login');
		const heading = await b.page.locator('h2').first().textContent();
		expect(heading?.toLowerCase()).toContain('sign in');
	});
});

// ============================================================================
// Export page
// ============================================================================

describe('export page', () => {
	const b = useBrowser();

	it('shows export options with scope selection', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/export/data');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toContain('Import');

		expect(await b.page.getByRole('radio', { name: /^Everything/ }).isChecked()).toBe(true);
		for (const name of [/^Only my profile/, /^Only my search settings/]) {
			expect(await b.page.getByRole('radio', { name }).isVisible()).toBe(true);
		}
	});

	it('offers to leave out search settings, and documents when there are any', async () => {
		// The search settings are always offered, and uploaded documents only when
		// there are any (`{#if contents.documentCount > 0}`).
		await b.page.goto('/export/data');
		await b.page.waitForLoadState('networkidle');
		await b.page.locator('summary', { hasText: 'Options' }).click();

		const form = b.page.locator('form[action="?/export"]');
		const settings = form.getByRole('checkbox', { name: /search settings/i });
		expect(await settings.isChecked()).toBe(true);

		// Whether the documents one renders depends on the account having
		// documents, which this suite does not seed. So: at most one, and no
		// checkbox besides these two and the one for text only.
		const documents = await form.getByRole('checkbox', { name: /uploaded documents/i }).count();
		expect(documents).toBeLessThanOrEqual(1);
		const textOnly = form.getByRole('checkbox', { name: /text only/i });
		expect(await textOnly.isChecked()).toBe(false);
		expect(await form.getByRole('checkbox').count()).toBe(2 + documents);
	});

	it('downloads the export at once, and keeps it in the list', async () => {
		await b.page.getByRole('radio', { name: /^Only my profile/ }).check();
		const downloading = b.page.waitForEvent('download');
		await b.page.getByRole('button', { name: 'Export', exact: true }).click();
		expect((await downloading).suggestedFilename()).toMatch(/-profile\.zip$/);
		await b.page.getByRole('heading', { name: 'Previous exports' }).waitFor();
	});
});

// ============================================================================
// Import page
// ============================================================================

describe('import page', () => {
	const b = useBrowser();

	it('shows import area with file upload', async () => {
		await loginViaUI(b.page);
		await b.page.goto('/export/import');
		await b.page.waitForLoadState('networkidle');

		const heading = await b.page.locator('h1').first().textContent();
		expect(heading?.trim()).toContain('Import');

		// File input should exist (may be hidden, attached to drag-drop area)
		const fileInput = b.page.locator('input[type="file"]');
		expect(await fileInput.count()).toBeGreaterThan(0);
	});

	it('takes a CV and every kind of export in the one field', async () => {
		const accept = await b.page.locator('main input[type="file"]').getAttribute('accept');
		expect(accept?.split(',')).toEqual(expect.arrayContaining(['.pdf', '.docx', '.json', '.zip']));
	});

	it('says what is wrong with a file that is neither', async () => {
		await b.page.locator('main input[type="file"]').setInputFiles({
			name: 'notes.json',
			mimeType: 'application/json',
			buffer: Buffer.from('not json')
		});
		await b.page.getByRole('alert').getByText("We can't read this file").waitFor();
	});

	it('has import/export tab navigation', async () => {
		const main = b.page.locator('main');
		const importTab = main.getByRole('link', { name: 'Import', exact: true });
		const exportTab = main.getByRole('link', { name: 'Export', exact: true });

		expect(await importTab.isVisible()).toBe(true);
		expect(await exportTab.isVisible()).toBe(true);

		// Click export tab and verify navigation
		const exportHref = await exportTab.getAttribute('href');
		await exportTab.click();
		await b.page.waitForURL(`**${exportHref}`, { timeout: 5000 });
		expect(b.page.url()).toContain('/data/profile-export');

		// Click import tab back
		await importTab.click();
		await b.page.waitForURL('**/data/profile-import', { timeout: 5000 });
		expect(b.page.url()).toContain('/data/profile-import');
	});
});

// ============================================================================
// Unauthenticated access
// ============================================================================

describe('unauthenticated access', () => {
	const b = useBrowser();

	it('redirects all dashboard routes to login', async () => {
		const routes = ['/home', '/jobs', '/billing', '/contacts'];

		for (const route of routes) {
			await b.page.goto(route);
			await b.page.waitForTimeout(500);
			expect(b.page.url(), `${route} should redirect`).toContain('/login');
		}
	});
});

// ============================================================================
// Logout
// ============================================================================

describe('logout', () => {
	const b = useBrowser();

	it('clearing cookies removes access to dashboard', async () => {
		await loginViaUI(b.page);
		await b.context.clearCookies();
		await b.page.goto('/home');
		await b.page.waitForTimeout(1000);
		expect(b.page.url()).toContain('/login');
	});
});
