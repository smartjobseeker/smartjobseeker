/**
 * The complete profile holds rows the applicant kept off every document, so it
 * opens for its owner and nobody else: not a visitor, not a share link, not
 * another signed-in user. And the Word file built from it is a real document
 * with the profile's text in it.
 */
import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockProfile = vi.fn();
vi.mock('#lib/server/profile/default.ts', () => ({
	getProfileForPublicPage: () => mockProfile()
}));
vi.mock('#lib/server/profile/translations.ts', () => ({
	loadTranslator: async (_id: number, locale: string | null) => ({ locale: locale ?? 'en' }),
	applyTranslations: () => {}
}));

const { completeProfileFilename, loadCompleteProfile } = await import('../complete-profile');
const { completeProfileDocx } = await import('../complete-profile-docx');

const profile = {
	id: 7,
	user_id: 'owner-1',
	name: 'Alex Morgan',
	title: 'Software Engineer',
	work_experiences: [
		{
			name: 'Acme Corp',
			position: 'Lead Engineer',
			start_date: '2019-03-01',
			tags: ['!resume', '!cv'],
			work_experience_achievements: [{ description: 'Shipped the checkout.' }],
			work_experience_projects: [{ name: 'Checkout rewrite', description: 'Rebuilt it.' }]
		},
		{
			name: 'Example Labs',
			position: 'Engineer',
			start_date: '2015-01-01',
			end_date: '2019-02-28',
			work_experience_achievements: [
				{ description: 'Built the importer.' },
				{ description: 'Ran the office network.', tags: ['!resume', '!cv'] }
			]
		}
	]
};

beforeEach(() => {
	mockProfile.mockReset();
	mockProfile.mockResolvedValue(structuredClone(profile));
});

describe('loadCompleteProfile', () => {
	it('opens for the owner', async () => {
		const complete = await loadCompleteProfile('alex-morgan', 'owner-1', null);
		expect(complete.profileId).toBe(7);
		expect(complete.locale).toBeNull();
		// The role kept off the documents is in it, after the one that is on them.
		const [work] = complete.document.sections;
		expect(work.entries.map((e) => e.title)).toEqual([
			'Example Labs | Engineer | 01/2015 - 02/2019'
		]);
		expect(work.heldBackEntries[0].projects).toHaveLength(1);
	});

	it.each([
		['a visitor', null],
		['another user', 'someone-else']
	])('is not found for %s', async (_who, userId) => {
		await expect(loadCompleteProfile('alex-morgan', userId, null)).rejects.toMatchObject({
			status: 404
		});
	});

	it('is not found for a profile that does not exist', async () => {
		mockProfile.mockResolvedValue(undefined);
		await expect(loadCompleteProfile('nobody', 'owner-1', null)).rejects.toMatchObject({
			status: 404
		});
	});

	it('names a translated download after its language', async () => {
		const complete = await loadCompleteProfile('alex-morgan', 'owner-1', 'nl');
		expect(complete.locale).toBe('nl');
		expect(completeProfileFilename(complete, 'docx')).toBe('alex-morgan-complete-profile-nl.docx');
		expect(completeProfileFilename({ slug: 'a"b\r\n', locale: null }, 'pdf')).toBe(
			'ab-complete-profile.pdf'
		);
	});
});

describe('completeProfileDocx', () => {
	it('builds a Word file holding the profile text', async () => {
		const complete = await loadCompleteProfile('alex-morgan', 'owner-1', null);
		const buffer = await completeProfileDocx(complete.document);
		const zip = await JSZip.loadAsync(buffer);
		const xml = await zip.file('word/document.xml')!.async('string');
		for (const text of [
			'Alex Morgan',
			'Shipped the checkout.',
			'Checkout rewrite',
			'Rebuilt it.',
			'Built the importer.',
			'Ran the office network.'
		]) {
			expect(xml).toContain(text);
		}
		// What is kept off the documents comes after its heading: the bullet
		// inside its role, the whole role at the end of its section.
		const at = (text: string) => xml.indexOf(text);
		const bulletHeading = at('Not on my standard CV:');
		const roleHeading = xml.lastIndexOf('Not on my standard CV');
		expect(bulletHeading).toBeGreaterThan(at('Built the importer.'));
		expect(at('Ran the office network.')).toBeGreaterThan(bulletHeading);
		expect(roleHeading).toBeGreaterThan(at('Ran the office network.'));
		expect(at('Acme Corp')).toBeGreaterThan(roleHeading);
	});
});
