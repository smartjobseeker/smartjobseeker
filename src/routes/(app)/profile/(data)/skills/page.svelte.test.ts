import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import SkillsPage from './+page.svelte';
import { SKILL_LEVELS } from '#lib/data/field-labels.ts';

/**
 * The Show-on switches, driven from the page rather than the editor.
 *
 * The editor is fine in isolation and its own test proves it, because that
 * test hands it a `$state` array. Production did not: the page mapped the
 * loaded categories inside a `$derived`, which yields a plain object graph,
 * and the editor's writes land on plain objects without waking anything. The
 * switch stayed where it was, and since each click recomputes from the stale
 * tags, turning off a second template threw away the first — `["!cv"]` where
 * `["!resume","!cv"]` was asked for.
 *
 * So the test mounts the page. Passing `$state` in here would reproduce the
 * editor's own test and miss the bug again; what has to be exercised is the
 * mapping the page actually performs on `data`.
 */

const refreshAll = vi.fn(async () => {});
vi.mock('$app/navigation', () => ({ refreshAll: () => refreshAll() }));

/** Every action POST the page makes, in order. */
let posted: { action: string; body: Record<string, string> }[] = [];
/** Every row the page stores: the last part of the URL, and what was sent. */
let written: { method: string; to: string; body: Record<string, unknown> }[] = [];
/** What the next write answers with. */
let answer: () => Response | Promise<Response>;

beforeEach(() => {
	posted = [];
	written = [];
	answer = () => new Response('{"success":true,"id":500}');
	refreshAll.mockClear();
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		}
	);
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			if (String(url).startsWith('/api/profile-versions')) {
				return new Response('[]', { status: 200 });
			}
			if (String(url).startsWith('/api/profile-section/')) {
				written.push({
					method: String(init?.method),
					to: String(url).replace('/api/profile-section/', ''),
					body: JSON.parse(String(init?.body))
				});
				return answer();
			}
			if (String(url).startsWith('/api/')) return new Response('{}', { status: 200 });
			const body: Record<string, string> = {};
			for (const [k, v] of init?.body as FormData) body[k] = String(v);
			posted.push({ action: String(url).replace('?/', ''), body });
			return new Response('{}', { status: 200 });
		})
	);
});

/** One category holding one skill, shaped as the load function returns it. */
function pageData(tags: string[] | null, level: string | null) {
	return {
		profileId: 1,
		levelOptions: SKILL_LEVELS,
		categories: [
			{
				id: 10,
				name: 'Languages',
				tags: null,
				note: null,
				tech_skills: [{ id: 100, name: 'Python', level, years_experience: null, tags }]
			}
		]
	};
}

function renderPage(tags: string[] | null = null, level: string | null = null) {
	// The page's own `PageData` carries the whole layout tree; the component
	// reads three fields of it.
	render(SkillsPage, {
		props: { data: pageData(tags, level) as never, form: null }
	});
}

/** A Show-on switch inside the open skill editor, by its label. */
const templateSwitch = (label: string) =>
	screen.getAllByRole('button').find((b) => b.textContent?.trim().startsWith(label))!;

async function openSkillEditor() {
	await fireEvent.click(screen.getByRole('button', { name: /Python/ }));
}

describe('skills page — Show on switches', () => {
	test('a switch moves when it is clicked', async () => {
		renderPage();
		await openSkillEditor();

		expect(templateSwitch('Resume').getAttribute('aria-pressed')).toBe('true');
		await fireEvent.click(templateSwitch('Resume'));
		expect(templateSwitch('Resume').getAttribute('aria-pressed')).toBe('false');

		// The other two are untouched: one switch is one statement.
		expect(templateSwitch('CV').getAttribute('aria-pressed')).toBe('true');
		expect(templateSwitch('Site').getAttribute('aria-pressed')).toBe('true');
	});

	test('a stored exclusion renders as an off switch and turns back on', async () => {
		renderPage(['!portfolio']);
		await openSkillEditor();

		expect(templateSwitch('Site').getAttribute('aria-pressed')).toBe('false');
		await fireEvent.click(templateSwitch('Site'));
		expect(templateSwitch('Site').getAttribute('aria-pressed')).toBe('true');
		await waitFor(() => expect(written.at(-1)?.body.tags).toBeNull());
	});

	test('each click is saved at once, on top of the one before', async () => {
		renderPage();
		await openSkillEditor();
		await fireEvent.click(templateSwitch('Resume'));
		await fireEvent.click(templateSwitch('CV'));

		await waitFor(() =>
			expect(written).toEqual([
				{
					method: 'PATCH',
					to: 'skill/100',
					body: { tags: ['!resume'], expected: { tags: null } }
				},
				{
					method: 'PATCH',
					to: 'skill/100',
					body: { tags: ['!resume', '!cv'], expected: { tags: ['!resume'] } }
				}
			])
		);
		// A reload would swap the rows under the open popup.
		expect(refreshAll).not.toHaveBeenCalled();
	});

	test('Undo moves the switch back, not just the server', async () => {
		renderPage();
		await openSkillEditor();
		await fireEvent.click(templateSwitch('Resume'));
		await fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

		await waitFor(() => expect(templateSwitch('Resume').getAttribute('aria-pressed')).toBe('true'));
		expect(written.at(-1)?.body.tags).toBeNull();
	});
});

const skillName = () => screen.getByPlaceholderText('Skill name') as HTMLInputElement;
const type = (value: string) => fireEvent.input(skillName(), { target: { value } });
const done = () => fireEvent.click(screen.getByRole('button', { name: 'Done' }));

describe('skills page: saving as you type', () => {
	test('a new name is stored without a button, and only the name', async () => {
		renderPage();
		await openSkillEditor();
		await type('Rust');
		await waitFor(() => expect(written).toHaveLength(1), { timeout: 2000 });
		expect(written[0].body).toEqual({ name: 'Rust', expected: { name: 'Python' } });
	});

	test('Done stores what was just typed', async () => {
		renderPage();
		await openSkillEditor();
		await type('Rust');
		await done();
		await waitFor(() => expect(written.at(-1)?.body.name).toBe('Rust'));
		expect(screen.queryByPlaceholderText('Skill name')).toBeNull();
	});

	test('an emptied name is not stored, and comes back when the popup closes', async () => {
		renderPage();
		await openSkillEditor();
		await type('');
		await done();
		expect(screen.getByRole('button', { name: /Python/ })).toBeTruthy();
		expect(written).toEqual([]);
	});

	test('a refused save says so, in the popup and on the skill', async () => {
		answer = () => new Response('{"message":"Level is not on the list"}', { status: 400 });
		renderPage();
		await openSkillEditor();
		await fireEvent.click(templateSwitch('Resume'));

		expect(await screen.findByText('Level is not on the list')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
		await done();
		expect(screen.getByTitle('Level is not on the list')).toBeTruthy();
	});

	test('a new skill waits for a name, and is created once however fast you type', async () => {
		let finish = (_: Response) => {};
		answer = () => new Promise((resolve) => (finish = resolve));
		renderPage();
		await fireEvent.click(screen.getByRole('button', { name: /^Add$/ }));
		await fireEvent.click(templateSwitch('Resume'));
		expect(written).toEqual([]);

		await type('Ru');
		await fireEvent.blur(skillName());
		await waitFor(() => expect(written).toHaveLength(1));
		expect(written[0]).toMatchObject({
			method: 'POST',
			to: 'skill',
			body: { name: 'Ru', tags: ['!resume'], category_id: 10 }
		});

		await type('Rust');
		await fireEvent.blur(skillName());
		expect(written).toHaveLength(1);
		finish(new Response('{"id":500}'));
		await waitFor(() => expect(written).toHaveLength(2));
		expect(written[1]).toEqual({
			method: 'PATCH',
			to: 'skill/500',
			body: { name: 'Rust', expected: { name: 'Ru' } }
		});
	});

	test('a refused name is not lost to a click elsewhere in the list', async () => {
		vi.stubGlobal('confirm', () => true);
		answer = () => new Response('{"message":"That name is taken"}', { status: 400 });
		renderPage();
		await openSkillEditor();
		await type('Rust');
		await done();
		await waitFor(() => expect(screen.getByTitle('That name is taken')).toBeTruthy());

		await fireEvent.click(screen.getByRole('button', { name: /duplicate|clone/i }));
		expect(await screen.findByText(/A change on this page is not saved/)).toBeTruthy();
		expect(posted).toEqual([]);
		expect(refreshAll).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: /Rust/ })).toBeTruthy();

		// Deleting what was refused is a way out.
		await fireEvent.click(screen.getByRole('button', { name: /Rust/ }));
		await fireEvent.click(screen.getByLabelText('Delete skill'));
		await waitFor(() => expect(posted.map((p) => p.action)).toEqual(['deleteSkill']));
	});

	test('a category renamed after a reload with its editor open still says when that is refused', async () => {
		const data = () => {
			const loaded = pageData(null, null);
			loaded.categories.push({ ...loaded.categories[0], id: 11, name: 'Tools', tech_skills: [] });
			return loaded as never;
		};
		const { rerender } = render(SkillsPage, { props: { data: data(), form: null } });
		const edit = (nth: number) =>
			fireEvent.click(screen.getAllByLabelText('Edit category name and note')[nth]);
		const box = () => screen.getByPlaceholderText<HTMLInputElement>('Category name');
		await edit(0);
		// What a click on a version tag does: new rows, and the editor stays open.
		await rerender({ data: data() });
		expect(box().value).toBe('Languages');
		await done();
		// Anything that changes the list again.
		await fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
		await done();

		answer = () => new Response('{"message":"That name is taken"}', { status: 400 });
		await edit(0);
		await fireEvent.input(box(), { target: { value: 'Tools' } });
		expect(await screen.findByText('That name is taken', {}, { timeout: 2000 })).toBeTruthy();
	});

	test('a new skill closed without a name is gone', async () => {
		renderPage();
		await fireEvent.click(screen.getByRole('button', { name: /^Add$/ }));
		await done();
		expect(screen.queryByText('new skill')).toBeNull();
		expect(written).toEqual([]);
	});

	test('deleting a skill whose first save is still under way deletes it on the server', async () => {
		vi.stubGlobal('confirm', () => true);
		let finish = (_: Response) => {};
		answer = () => new Promise((resolve) => (finish = resolve));
		renderPage();
		await fireEvent.click(screen.getByRole('button', { name: /^Add$/ }));
		await type('Rust');
		await fireEvent.blur(skillName());
		await waitFor(() => expect(written).toHaveLength(1));
		await fireEvent.click(screen.getByLabelText('Delete skill'));
		expect(posted).toEqual([]);
		finish(new Response('{"id":500}'));
		await waitFor(() => expect(posted).toEqual([{ action: 'deleteSkill', body: { id: '500' } }]));
	});

	test('a level that is not on the list can be replaced', async () => {
		renderPage(null, 'guru');
		await openSkillEditor();
		await fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'expert' } });
		await done();
		// The server would refuse to read the old one, so it is not sent along.
		await waitFor(() => expect(written[0]?.body).toEqual({ level: 'expert', expected: {} }));
	});
});

/**
 * A new category opens with its name field. The page once handed the editor
 * plain objects, which never compared equal to the row in its state, so the
 * field did not open.
 */
describe('skills page: categories', () => {
	test('a new category is stored once it has a name, and takes skills then', async () => {
		renderPage();
		await fireEvent.click(screen.getByRole('button', { name: /Add category/ }));
		expect(screen.getByText('Give the category a name to add skills.')).toBeTruthy();

		const name = screen.getByPlaceholderText('Category name');
		await fireEvent.input(name, { target: { value: 'Tools' } });
		await done();

		await waitFor(() =>
			expect(written).toEqual([
				{
					method: 'POST',
					to: 'skill_category',
					body: { name: 'Tools', note: null, profile_id: 1 }
				}
			])
		);
		await waitFor(() => expect(screen.getAllByRole('button', { name: /^Add$/ })).toHaveLength(2));
	});

	test('a note is stored as you type', async () => {
		renderPage();
		await fireEvent.click(screen.getByLabelText('Edit category name and note'));
		await fireEvent.input(screen.getByPlaceholderText(/^Note/), { target: { value: 'for CVs' } });
		await waitFor(() => expect(written).toHaveLength(1), { timeout: 2000 });
		expect(written[0]).toEqual({
			method: 'PATCH',
			to: 'skill_category/10',
			body: { note: 'for CVs', expected: { note: null } }
		});
	});
});
