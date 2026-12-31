import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ItemGroup, ItemRow } from '#lib/tailoring.ts';
import type { WordingState } from '#lib/field-variants.ts';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/') } }));

const { default: DocumentEditor } = await import('./DocumentEditor.svelte');

const row = (entityType: string, entityId: number, label: string, over: Partial<ItemRow> = {}) => ({
	entityType,
	entityId,
	label,
	on: true,
	reason: '',
	source: 'base' as const,
	score: null,
	...over
});
const ITEMS: ItemGroup[] = [
	{
		key: 'work_experience:9',
		section: 'experience',
		entityType: 'work_experience',
		entityId: 9,
		title: 'Engineer at Initech',
		subtitle: null,
		on: true,
		rows: [
			row('work_experience_achievement', 1, 'Built the thing'),
			row('work_experience_achievement', 2, 'Held the meetings', {
				on: false,
				source: 'user',
				reason: 'you chose to hide this'
			})
		]
	},
	{
		key: 'tech_skill_category:4',
		section: 'skills',
		entityType: 'tech_skill_category',
		entityId: 4,
		title: 'Backend',
		subtitle: null,
		on: true,
		rows: [
			row('tech_skill', 40, 'Python'),
			row('tech_skill', 41, 'COBOL', { on: false, profileOnly: true })
		],
		words: [
			{ id: 7, name: 'Monitoring', reason: '', on: true, inherited: false, beforeSkillId: null }
		]
	}
];
const TITLE: WordingState = {
	key: 'profile:1:title',
	entity: 'profile',
	entityId: 1,
	field: 'title',
	label: 'Professional Title',
	context: null,
	multiline: false,
	rows: 1,
	own: 'Engineer',
	options: [],
	pickedId: null,
	from: 'own',
	inheritedFrom: null,
	source: 'base',
	reason: null,
	templateDefaults: []
};
const profile = {
	id: 1,
	name: 'Alex Morgan',
	title: 'Engineer',
	educations: [],
	languages: [],
	certificates: [],
	references: [],
	side_projects: [],
	highlights: [],
	profile_versions: [],
	work_experiences: [
		{
			id: 9,
			name: 'Initech',
			position: 'Engineer',
			start_date: '2020-01-01',
			work_experience_achievements: [
				{ id: 1, description: 'Built the thing' },
				{ id: 2, description: 'Held the meetings' }
			]
		}
	],
	tech_skill_categories: [
		{
			id: 4,
			name: 'Backend',
			tech_skills: [
				{ id: 40, name: 'Python' },
				{ id: 41, name: 'COBOL' },
				// A word of this version, as skill-words.ts puts one in the tree.
				{ id: -7, name: 'Monitoring' }
			]
		}
	]
};

const mount = (template: { config: object } | null, over: object = {}) =>
	render(DocumentEditor, {
		document: { profile, template, type: 'resume', versionId: null, locale: 'en' } as never,
		items: ITEMS,
		wordings: [TITLE],
		docType: 'resume',
		baseSlug: 'backend',
		...over
	});
const button = (name: string) => screen.queryByRole('button', { name });
/** What the form behind the clicks holds. */
const posted = (container: HTMLElement, action: string) =>
	Object.fromEntries(
		new FormData(container.querySelector<HTMLFormElement>(`form[action="${action}"]`)!)
	);

const submit = vi.fn();
beforeEach(() => {
	submit.mockClear();
	HTMLFormElement.prototype.requestSubmit = submit;
});

describe.each([
	['the built-in layout', null],
	['a template', { config: {} }]
])('editing on %s', (_, template) => {
	test('draws what is left out where it would print, faded', () => {
		mount(template);
		expect(button('Hide Built the thing')?.hasAttribute('data-off')).toBe(false);
		expect(button('Show Held the meetings')?.hasAttribute('data-off')).toBe(true);
		expect(button('Hide Engineer at Initech')?.textContent).toContain('Initech');
		expect(button('Hide Backend')).toBeTruthy();
	});

	test('draws only what prints when asked to', async () => {
		mount(template);
		await fireEvent.click(screen.getByRole('checkbox', { name: 'Show hidden items' }));
		expect(screen.queryByText('Held the meetings')).toBeNull();
		expect(button('Hide Built the thing')).toBeTruthy();
	});

	test('switches what is clicked, for this job', async () => {
		const { container } = mount(template);
		await fireEvent.click(button('Show Held the meetings')!);
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		expect(posted(container, '?/setItemState')).toEqual({
			entity_type: 'work_experience_achievement',
			entity_id: '2',
			doc_type: 'resume',
			base_slug: 'backend',
			on: '1',
			within_type: '',
			within_id: ''
		});
	});

	// Its own state changed and the page didn't, since the role stayed hidden.
	test.each([
		[
			'a hidden item, with the role',
			'Show Held the meetings',
			'work_experience_achievement:2',
			'work_experience:9'
		],
		['an item shown of itself, by the role alone', 'Show Built the thing', 'work_experience:9', ':']
	])('shows %s it is in', async (_, name, item, within) => {
		const { container } = mount(template, { items: [{ ...ITEMS[0], on: false }, ITEMS[1]] });
		await fireEvent.click(button(name)!);
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		const sent = posted(container, '?/setItemState');
		expect(sent.on).toBe('1');
		expect(`${sent.entity_type}:${sent.entity_id}`).toBe(item);
		expect(`${sent.within_type}:${sent.within_id}`).toBe(within);
	});

	test('shows and hides the contact details', async () => {
		const gitlab = {
			id: 'g1',
			name: 'GitLab',
			url: 'https://gitlab.com/alex',
			documents: ['resume', 'cv']
		};
		const { container } = mount(template, {
			document: {
				profile: {
					...profile,
					email_address: 'alex@example.com',
					phone_number: '+31 6 0000 0000',
					other_profiles: [gitlab]
				},
				template,
				type: 'resume',
				versionId: null,
				locale: 'en'
			} as never,
			contacts: [
				{ key: 'email', label: 'Email', on: true },
				{ key: 'phone', label: 'Phone', on: false },
				{ key: 'website', label: 'Website', on: true },
				{ key: 'other:g1', label: 'GitLab', on: true }
			]
		});
		expect(button('Hide Email')?.hasAttribute('data-off')).toBe(false);
		expect(button('Show Phone')?.hasAttribute('data-off')).toBe(true);
		// The profile has none to print.
		expect(button('Hide Website')).toBeNull();

		await fireEvent.click(button('Hide GitLab')!);
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		expect(posted(container, '?/setContact')).toEqual({
			contact: 'other:g1',
			doc_type: 'resume',
			base_slug: 'backend',
			on: '0'
		});

		await fireEvent.click(screen.getByRole('checkbox', { name: 'Show hidden items' }));
		expect(screen.queryByText('+31 6 0000 0000')).toBeNull();
		expect(button('Hide Email')).toBeTruthy();
	});

	test('takes off a word of this job, which is no skill to hide', async () => {
		const { container } = mount(template);
		await fireEvent.click(button('Hide Monitoring')!);
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		expect(submit.mock.instances[0]).toBe(
			container.querySelector('form[action="?/removeSkillWord"]')
		);
		expect(posted(container, '?/removeSkillWord')).toEqual({ word_id: '7' });
	});

	test('folds away the skills kept off every document', async () => {
		mount(template);
		expect(button('Show COBOL')).toBeNull();
		await fireEvent.click(button('+1 more')!);
		expect(button('Show COBOL')).toBeTruthy();
	});

	test('a group with nothing but skills kept off every document stays, so they can be put on', () => {
		const [role, group] = ITEMS;
		mount(template, {
			items: [role, { ...group, words: [], rows: group.rows.filter((r) => r.profileOnly) }],
			document: {
				profile: {
					...profile,
					tech_skill_categories: [
						{ id: 4, name: 'Backend', tech_skills: [{ id: 41, name: 'COBOL' }] }
					]
				},
				template,
				type: 'resume',
				versionId: null,
				locale: 'en'
			}
		});
		expect(button('Show COBOL')).toBeTruthy();
		expect(button('+1 more')).toBeNull();
	});

	test('lets a title be typed in where it stands', async () => {
		mount(template);
		await fireEvent.click(button('Change the professional title')!);
		expect(screen.getByRole('textbox', { name: 'Professional Title' }).textContent).toBe(
			'Engineer'
		);
	});

	test('is only a document when there is nothing to change', () => {
		mount(template, { items: [] });
		expect(screen.getByText('Built the thing')).toBeTruthy();
		expect(screen.queryAllByRole('button')).toHaveLength(0);
		expect(screen.queryByRole('checkbox')).toBeNull();
	});
});

test('says why something is off, and on a tap asks first', async () => {
	mount(null);
	const line = button('Show Held the meetings')!;
	await fireEvent(line, new MouseEvent('pointerover', { bubbles: true }));
	expect(screen.getByRole('tooltip').textContent).toContain('you chose to hide this');

	const tap = new MouseEvent('pointerdown', { bubbles: true });
	Object.defineProperty(tap, 'pointerType', { value: 'touch' });
	await fireEvent(line, tap);
	await fireEvent.click(line);
	expect(submit).not.toHaveBeenCalled();
	await fireEvent.click(screen.getByRole('button', { name: 'Show' }));
	await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
});
