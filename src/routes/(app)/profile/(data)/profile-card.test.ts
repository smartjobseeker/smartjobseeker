import { afterEach, expect, it, vi } from 'vitest';
import { saveProfileFields, textsOf } from './profile-card';

afterEach(() => vi.unstubAllGlobals());

function answer(response: Response) {
	const fetch = vi.fn().mockResolvedValue(response);
	vi.stubGlobal('fetch', fetch);
	return fetch;
}

it('gives a card its own columns, with an unset one as an empty text', () => {
	const row = { title: 'Engineer', summary: null, email_address: 'alex@example.com' };
	expect(textsOf(['title', 'summary'], row)).toEqual({ title: 'Engineer', summary: '' });
	expect(textsOf(['title'], null)).toEqual({ title: '' });
});

it('sends only what changed', async () => {
	const fetch = answer(new Response('{}'));
	const before = { summary: 'Same.', looking_for_text: '' };
	await saveProfileFields(7, { ...before, looking_for_text: 'A small team.' }, before);
	expect(fetch).toHaveBeenCalledOnce();
	expect(fetch.mock.calls[0][0]).toBe('/api/profile/7');
	expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ looking_for_text: 'A small team.' });
});

it('sends nothing when nothing changed', async () => {
	const fetch = answer(new Response('{}'));
	await saveProfileFields(7, { summary: 'Same.' }, { summary: 'Same.' });
	expect(fetch).not.toHaveBeenCalled();
});

it('fails with the reason the server gives', async () => {
	answer(new Response(JSON.stringify({ message: 'Too long' }), { status: 400 }));
	await expect(saveProfileFields(7, { summary: 'x' }, { summary: '' })).rejects.toThrow('Too long');
});
