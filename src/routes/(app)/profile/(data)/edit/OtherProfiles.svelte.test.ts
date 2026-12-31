/**
 * The list hands its parent only what can be saved: null while a row is half
 * typed, so that a profile being edited isn't deleted by leaving it out.
 */
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, test, vi } from 'vitest';
import type { OtherProfile } from '#lib/other-profiles.ts';
import OtherProfiles from './OtherProfiles.svelte';

const gitlab: OtherProfile = {
	id: 'abc1',
	name: 'GitLab',
	url: 'https://gitlab.com/alex',
	documents: []
};
let component: ReturnType<typeof mount> | null = null;

function list(initial: OtherProfile[] = []) {
	const onchange = vi.fn<(value: OtherProfile[] | null) => void>();
	const target = document.createElement('div');
	document.body.append(target);
	component = mount(OtherProfiles, { target, props: { initial, onchange } });
	flushSync();
	const inputs = (type: string) => [
		...target.querySelectorAll<HTMLInputElement>(`input[type="${type}"]`)
	];
	const fill = (input: HTMLInputElement, value: string, leave = true) => {
		input.value = value;
		input.dispatchEvent(new Event('input', { bubbles: true }));
		if (leave) input.dispatchEvent(new Event('change', { bubbles: true }));
		flushSync();
	};
	const press = (label: string) => {
		[...target.querySelectorAll('button')]
			.find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(label))
			?.click();
		flushSync();
	};
	const show = (component as unknown as { show: (v: OtherProfile[]) => void }).show;
	return { target, onchange, inputs, fill, press, show };
}

afterEach(async () => {
	if (component) await unmount(component);
	component = null;
	document.body.innerHTML = '';
});

test('names a new profile after its domain and shows the icon of the site', () => {
	const l = list();
	l.press('Add profile');
	l.fill(l.inputs('url')[0], 'gitlab.com/alex');
	expect(l.inputs('text')[0].value).toBe('Gitlab');
	expect(l.target.querySelector('img')?.getAttribute('src')).toBe('/api/site-logo/gitlab.com');
	expect(l.onchange).toHaveBeenLastCalledWith([
		{
			id: expect.any(String),
			name: 'Gitlab',
			url: 'https://gitlab.com/alex',
			documents: ['cv']
		}
	]);
});

test('a suggested name follows the address, one the applicant typed stays', () => {
	const l = list();
	l.press('Add profile');
	l.fill(l.inputs('url')[0], 'https://gitlab.com/alex');
	l.fill(l.inputs('url')[0], 'https://codeberg.org/alex');
	expect(l.inputs('text')[0].value).toBe('Codeberg');
	l.fill(l.inputs('text')[0], 'My code');
	l.fill(l.inputs('url')[0], 'https://gitlab.com/alex');
	expect(l.inputs('text')[0].value).toBe('My code');
});

test('holds the save while an address is no address, and says so once it is left', () => {
	const l = list([gitlab]);
	l.fill(l.inputs('url')[0], 'https://git', false);
	expect(l.onchange).toHaveBeenLastCalledWith(null);
	expect(l.target.textContent).not.toContain("isn't saved yet");
	l.fill(l.inputs('url')[0], 'https://git');
	expect(l.target.textContent).toContain("isn't saved yet");
});

test('choosing its documents, and changing its address, keep its id', () => {
	const l = list([gitlab]);
	const select = l.target.querySelector('select')!;
	expect(select.value).toBe('none');
	select.value = 'both';
	select.dispatchEvent(new Event('change', { bubbles: true }));
	flushSync();
	l.fill(l.inputs('url')[0], 'https://gitlab.com/alexm');
	expect(l.onchange).toHaveBeenLastCalledWith([
		{ ...gitlab, url: 'https://gitlab.com/alexm', documents: ['resume', 'cv'] }
	]);
});

test('removes one', () => {
	const l = list([gitlab]);
	l.press('Remove GitLab');
	expect(l.onchange).toHaveBeenLastCalledWith([]);
});

test('a save that lands leaves a half-typed row alone; an undo replaces the rows', () => {
	const l = list([gitlab]);
	const renamed = [{ ...gitlab, name: 'Code' }];
	l.fill(l.inputs('text')[0], 'Code');
	l.press('Add profile');
	l.fill(l.inputs('url')[1], 'npmj', false);
	l.show(renamed);
	flushSync();
	expect(l.inputs('url')).toHaveLength(2);
	l.show([gitlab]);
	flushSync();
	expect(l.inputs('text').map((i) => i.value)).toEqual(['GitLab']);
});
