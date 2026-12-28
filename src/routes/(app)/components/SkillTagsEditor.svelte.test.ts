/**
 * Adding a skill: the popup that opens is for its name, so the name field
 * has the focus.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import SkillTagsEditor from './SkillTagsEditor.svelte';

// The popup keeps itself in view with a ResizeObserver, which jsdom lacks.
beforeEach(() => {
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			disconnect() {}
		}
	);
});

describe('SkillTagsEditor', () => {
	test('puts the cursor in the name of a skill just added', async () => {
		render(SkillTagsEditor, { props: { skills: [{ name: 'React' }] } });
		await fireEvent.click(screen.getByRole('button', { name: /Add/ }));
		expect(document.activeElement).toBe(screen.getByPlaceholderText('Skill name'));
	});

	test('leaves the focus alone when an existing skill is opened', async () => {
		render(SkillTagsEditor, { props: { skills: [{ name: 'React' }] } });
		const chip = screen.getByRole('button', { name: /React/ });
		chip.focus();
		await fireEvent.click(chip);
		expect(document.activeElement).not.toBe(screen.getByPlaceholderText('Skill name'));
	});
});
