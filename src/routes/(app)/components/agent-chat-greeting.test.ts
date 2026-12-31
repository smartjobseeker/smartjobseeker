import { describe, expect, it } from 'vitest';
import { chatGreeting, GREETINGS } from './agent-chat-greeting';

/** The app's own routes, as `page.route.id` names them. */
const routes = Object.keys(import.meta.glob('../**/+page.svelte')).map((file) =>
	file.replace('..', '/(app)').replace('/+page.svelte', '')
);

describe('chatGreeting', () => {
	it('has a greeting for one job that is not the one for the list', () => {
		expect(chatGreeting('/(app)/jobs/[id]')).toBe(GREETINGS['/jobs/[id]']);
		expect(chatGreeting('/(app)/jobs')).toBe(GREETINGS['/jobs']);
	});

	it('uses the closest page above one without its own', () => {
		expect(chatGreeting('/(app)/applications/[id]/salary')).toBe(GREETINGS['/applications/[id]']);
		expect(chatGreeting('/(app)/jobs/import/tasks/[id]')).toBe(GREETINGS['/jobs']);
	});

	it('ignores the groups inside a route', () => {
		expect(chatGreeting('/(app)/profile/(data)/stories/[id]')).toBe(
			GREETINGS['/profile/stories/[id]']
		);
	});

	it('has a general one for every other page', () => {
		const general = chatGreeting('/(app)/home');
		expect(general.questions.length).toBeGreaterThan(0);
		expect(Object.values(GREETINGS)).not.toContain(general);
		expect(chatGreeting(null)).toBe(general);
	});

	it('names only pages that exist', () => {
		const paths = routes.map((id) => `${id.replace(/\/\([^/]+\)/g, '')}/`);
		for (const route of Object.keys(GREETINGS)) {
			expect(
				paths.some((path) => path.startsWith(`${route}/`)),
				route
			).toBe(true);
		}
	});
});
