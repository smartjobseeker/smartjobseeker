import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import AutoSaveIndicator from './AutoSaveIndicator.svelte';
import TranslatableField from './TranslatableField.svelte';
import type { SaveStatus } from './auto-save.svelte.ts';

const status = (over: Partial<SaveStatus> = {}): SaveStatus => ({
	status: 'idle',
	error: null,
	canUndo: false,
	undo: vi.fn(),
	retry: vi.fn(),
	...over
});

describe('AutoSaveIndicator', () => {
	it('keeps Undo once the save is no longer news', async () => {
		const field = status({ canUndo: true });
		render(AutoSaveIndicator, { field, idleLabel: 'Saves as you type' });
		expect(screen.getByText('Changed')).toBeTruthy();
		expect(screen.queryByText('Saves as you type')).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		expect(field.undo).toHaveBeenCalledOnce();
	});

	it('says only the idle label while there is nothing to undo', () => {
		render(AutoSaveIndicator, { field: status(), idleLabel: 'Saves as you type' });
		expect(screen.getByText('Saves as you type')).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('sits under a text field that is given its save', () => {
		render(TranslatableField, {
			entity: 'profile',
			id: 0,
			field: 'summary',
			value: 'Text',
			save: status({ status: 'saved', canUndo: true })
		});
		expect(screen.getByText('Saved')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
	});
});
