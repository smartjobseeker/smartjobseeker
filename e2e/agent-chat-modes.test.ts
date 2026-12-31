/**
 * Browser E2E for where the assistant sits: beside the page, in its place, or
 * over the whole screen on a phone.
 *
 * What matters is what the page can still do meanwhile, which only a browser
 * can tell: the panel used to lay an invisible button over everything, so a
 * page in plain sight took no clicks. The assistant's answers are stubbed;
 * nothing here calls a model or writes a conversation.
 */

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Locator, Page, Route } from 'patchright';
import { loginViaUI, useBrowser } from './browser';

const LONG = Array.from(
	{ length: 12 },
	(_, i) => `Paragraph ${i + 1}. ${'Words that wrap differently at every width. '.repeat(6)}`
).join('\n\n');
const THREADS: Record<number, { role: string; content: string }[]> = {
	1: [
		{ role: 'user', content: 'What should I work on?' },
		{ role: 'assistant', content: `Start with [your skills](/profile/skills).\n\n${LONG}` },
		{ role: 'user', content: 'And then?' },
		{ role: 'assistant', content: LONG }
	],
	2: [{ role: 'user', content: 'Another conversation' }]
};

const json = (route: Route, body: object) =>
	route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });

describe('assistant modes', () => {
	const b = useBrowser();
	let panel: Locator;
	let input: Locator;
	/** Answers the message being sent. */
	let answer: (() => Promise<void>) | undefined;

	async function stubAssistant(page: Page) {
		await page.route('**/api/ai/agent/conversations?*', (route) =>
			json(route, {
				success: true,
				conversations: [1, 2].map((id) => ({
					id,
					title: `Thread ${id}`,
					last_message_at: '2026-01-01T00:00:00Z'
				}))
			})
		);
		await page.route(/\/api\/ai\/agent\/conversations\/\d+/, (route) => {
			const id = Number(new URL(route.request().url()).pathname.split('/').pop());
			return json(route, { success: true, messages: THREADS[id] });
		});
		await page.route('**/api/ai/agent', (route) => {
			answer = () =>
				json(route, { success: true, reply: 'The late answer', conversation_id: 1, message_id: 9 });
		});
	}

	async function open(path = '/home', width = 1920, height = 900) {
		await b.page.setViewportSize({ width, height });
		await b.page.goto(path);
		await b.page.waitForLoadState('networkidle');
		await b.page.getByRole('button', { name: 'Open assistant' }).click();
		await panel.waitFor();
	}
	const box = async (l: Locator) => (await l.boundingBox())!;
	const toFocus = () => panel.getByRole('button', { name: 'Focus on the chat' }).click();
	const mainShown = () => b.page.locator('main').isVisible();

	beforeAll(async () => {
		await loginViaUI(b.page);
		await stubAssistant(b.page);
		panel = b.page.getByRole('complementary', { name: 'Your AI assistant' });
		input = b.page.getByPlaceholder('Ask your assistant…');
	});

	beforeEach(async () => {
		await b.page.evaluate(() => {
			localStorage.removeItem('sjs:agentChat:layout');
			localStorage.removeItem('sjs:agentChat:pointer');
		});
	});

	it('sits beside a page that moves over and stays usable', async () => {
		await open('/profile/skills');
		const side = await box(panel);
		const content = await box(b.page.locator('main > div'));
		expect(side.width).toBe(400);
		expect(content.x + content.width).toBeLessThanOrEqual(side.x);

		// The page's own links work, and the chat is still there afterwards.
		await input.fill('half a message');
		await b.page.locator('aside nav').getByRole('link', { name: 'Overview' }).click();
		await b.page.waitForURL('**/home');
		expect(await input.inputValue()).toBe('half a message');

		// Esc on the page is the page's, in the chat it closes the chat.
		await b.page.locator('main').click({ position: { x: 300, y: 5 } });
		await b.page.keyboard.press('Escape');
		expect(await panel.isVisible()).toBe(true);
		await input.press('Escape');
		await panel.waitFor({ state: 'detached' });
	});

	it('is dragged to a width it remembers', async () => {
		await open();
		const { x, y, height } = await box(panel);
		const drag = async (from: number, to: number) => {
			await b.page.mouse.move(from, y + height / 2);
			await b.page.mouse.down();
			await b.page.mouse.move(to, y + height / 2, { steps: 4 });
			await b.page.mouse.up();
		};
		await drag(x, x - 150);
		await expect.poll(async () => (await box(panel)).width).toBe(550);
		await open();
		expect((await box(panel)).width).toBe(550);

		await drag((await box(panel)).x, 100);
		await expect.poll(async () => (await box(panel)).width).toBe(700);
	});

	it('lies over the page on a window too narrow for both', async () => {
		await open('/home', 1280);
		const before = await b.page.locator('main').evaluate((el) => getComputedStyle(el).paddingRight);
		expect(before).toBe('16px');
		expect((await box(panel)).width).toBe(400);
	});

	it('takes the place of the page in focus, and gives it back as it was', async () => {
		await open('/profile/skills', 1920, 500);
		await b.page.evaluate(() => window.scrollTo(0, 200));
		const scrolled = await b.page.evaluate(() => window.scrollY);
		expect(scrolled).toBeGreaterThan(0);
		await input.fill('half a message');

		await toFocus();
		expect(await mainShown()).toBe(false);
		expect(await input.inputValue()).toBe('half a message');
		await panel.getByRole('button', { name: /^Thread 1/ }).click();
		await panel.getByText('What should I work on?').waitFor();
		expect((await box(input)).width).toBeLessThanOrEqual(760);
		const beside = panel.getByRole('button', { name: 'Show the chat beside the page' });
		expect(await beside.locator('svg').getAttribute('data-icon')).toBe(
			'down-left-and-up-right-to-center'
		);

		await b.page.keyboard.press('Escape');
		expect(await mainShown()).toBe(true);
		expect(await panel.isVisible()).toBe(true);
		expect(await b.page.evaluate(() => window.scrollY)).toBe(scrolled);

		// The shortcut does the same, both ways, and the choice is remembered.
		await b.page.keyboard.press('Control+j');
		await expect.poll(mainShown).toBe(false);
		await open();
		await expect.poll(mainShown).toBe(false);
	});

	it('keeps the reader where they were when the width changes', async () => {
		await open();
		await toFocus();
		await panel.getByRole('button', { name: /^Thread 1/ }).click();
		const second = panel.locator('[data-message]').nth(2);
		await second.evaluate((el) => el.scrollIntoView({ block: 'start' }));
		const top = (await box(second)).y;
		await b.page.keyboard.press('Control+j');
		await expect.poll(mainShown).toBe(true);
		// Its neighbour above may be the one held still, a pixel or so off.
		expect(Math.abs((await box(second)).y - top)).toBeLessThan(60);
	});

	it('opens a link to the app beside the chat', async () => {
		await open();
		await toFocus();
		await panel.getByRole('button', { name: /^Thread 1/ }).click();
		await panel.getByRole('link', { name: 'your skills' }).click();
		await b.page.waitForURL('**/profile/skills');
		await expect.poll(mainShown).toBe(true);
		expect(await panel.getByText('What should I work on?').count()).toBe(1);
		expect(b.context.pages().length).toBe(1);
	});

	it('does not put a late answer into another conversation', async () => {
		await open();
		await toFocus();
		await panel.getByRole('button', { name: /^Thread 1/ }).click();
		await panel.getByText('And then?').waitFor();
		await input.fill('A slow question');
		await input.press('Enter');
		await panel.getByText('Thinking…').waitFor();
		await expect.poll(() => answer !== undefined).toBe(true);

		await panel.getByRole('button', { name: /^Thread 2/ }).click();
		await panel.getByText('Another conversation').waitFor();
		expect(await panel.getByText('Thinking…').count()).toBe(0);
		await answer!();
		await b.page.waitForTimeout(500);
		expect(await panel.getByText('The late answer').count()).toBe(0);
	});

	it('fills the screen on a phone, and makes way for a page', async () => {
		await b.page.setViewportSize({ width: 390, height: 800 });
		await b.page.goto('/home');
		await b.page.waitForLoadState('networkidle');
		// Its button comes with the menu: above the menu's own, clear of the links.
		const ask = b.page.getByRole('button', { name: 'Ask AI' });
		expect(await ask.count()).toBe(0);
		await b.page.getByRole('button', { name: 'Open menu' }).click();
		const askBox = await box(ask);
		const closeMenu = b.page.locator('button[aria-label="Close menu"].rounded-full');
		expect(askBox.y + askBox.height).toBeLessThan((await box(closeMenu)).y);
		expect(askBox.x).toBeGreaterThan((await box(b.page.locator('aside:has(nav)'))).width);

		// The menu's button closes it again, and says so.
		expect(await closeMenu.locator('svg').getAttribute('data-icon')).toBe('xmark');
		await closeMenu.click();
		await ask.waitFor({ state: 'detached' });
		await b.page.getByRole('button', { name: 'Open menu' }).click();
		await ask.click();
		await panel.waitFor();
		expect(await box(panel)).toEqual({ x: 0, y: 0, width: 390, height: 800 });
		expect(await panel.getByRole('button', { name: 'Focus on the chat' }).count()).toBe(0);

		await panel.getByRole('button', { name: 'Conversation history' }).click();
		await panel.getByRole('button', { name: /^Thread 1/ }).click();
		await panel.getByRole('link', { name: 'your skills' }).click();
		await b.page.waitForURL('**/profile/skills');
		await panel.waitFor({ state: 'detached' });
	});

	it('closes the menu the logo opened on a tap beside it', async () => {
		await b.page.setViewportSize({ width: 390, height: 800 });
		await b.page.goto('/home');
		await b.page.waitForLoadState('networkidle');
		const ask = b.page.getByRole('button', { name: 'Ask AI' });
		await b.page.getByRole('link', { name: 'Smart Job Seeker, home' }).click();
		await ask.waitFor();
		// The overlay reaches under the menu, so tap where only the overlay is.
		await b.page
			.locator('button[aria-label="Close menu"].inset-0')
			.click({ position: { x: 370, y: 300 }, timeout: 5000 });
		await ask.waitFor({ state: 'detached' });
	});

	it('keeps a feedback draft clear of the menu button on a phone', async () => {
		await b.page.setViewportSize({ width: 390, height: 800 });
		await b.page.goto('/home');
		await b.page.waitForLoadState('networkidle');
		const menu = b.page.getByRole('button', { name: 'Open menu' });
		await menu.click();
		await b.page.getByRole('button', { name: 'Send Feedback' }).click();
		await b.page.locator('textarea').first().fill('half a thought');
		await b.page
			.getByRole('button', { name: 'Minimize feedback' })
			.first()
			.click({
				position: { x: 5, y: 100 }
			});

		const draft = b.page.getByRole('button', { name: 'Restore feedback draft' });
		await draft.waitFor();
		const draftBox = await box(draft);
		expect(draftBox.y + draftBox.height).toBeLessThan((await box(menu)).y);
		await menu.click();
		expect(await draft.isVisible()).toBe(false);
	});
});
