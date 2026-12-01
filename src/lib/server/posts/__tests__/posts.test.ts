import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {}, db: {} }));

import { isValidSlug, normalizeLanguage, PostError, slugify } from '../posts';
import { postIsIndexable, robotsValue } from '../indexing';

describe('slugify', () => {
	it('folds accents and joins words with hyphens', () => {
		expect(slugify('Café au lait: notes & thoughts!')).toBe('cafe-au-lait-notes-thoughts');
	});
	it('is empty when nothing is left, so the caller can fall back', () => {
		expect(slugify('!!!')).toBe('');
	});
	it('cuts long titles without a trailing hyphen', () => {
		const slug = slugify('word '.repeat(40));
		expect(slug.length).toBeLessThanOrEqual(80);
		expect(slug.endsWith('-')).toBe(false);
		expect(isValidSlug(slug)).toBe(true);
	});
});

describe('isValidSlug', () => {
	it('accepts what slugify writes and refuses the rest', () => {
		expect(isValidSlug('moving-off-cron')).toBe(true);
		expect(isValidSlug('Moving')).toBe(false);
		expect(isValidSlug('a--b')).toBe(false);
		expect(isValidSlug('-a')).toBe(false);
		expect(isValidSlug('../etc')).toBe(false);
		expect(isValidSlug('')).toBe(false);
	});
});

describe('normalizeLanguage', () => {
	it('normalizes case and allows a region', () => {
		expect(normalizeLanguage('EN')).toBe('en');
		expect(normalizeLanguage('pt-br')).toBe('pt-BR');
		expect(normalizeLanguage('  ')).toBeNull();
	});
	it('refuses what is not a language code', () => {
		expect(() => normalizeLanguage('english please')).toThrow(PostError);
		expect(() => normalizeLanguage('"><script>')).toThrow(PostError);
	});
});

describe('postIsIndexable', () => {
	const post = { status: 'published', indexable: true };
	it('needs the plan, the switch and publication, all three', () => {
		expect(postIsIndexable(post, true)).toBe(true);
		expect(postIsIndexable(post, false)).toBe(false);
		expect(postIsIndexable({ ...post, indexable: false }, true)).toBe(false);
		expect(postIsIndexable({ ...post, status: 'draft' }, true)).toBe(false);
		expect(postIsIndexable({ ...post, status: 'unpublished' }, true)).toBe(false);
	});
	it('says so in the robots value', () => {
		expect(robotsValue(true)).toBe('index, follow');
		expect(robotsValue(false)).toBe('noindex, nofollow');
	});
});
