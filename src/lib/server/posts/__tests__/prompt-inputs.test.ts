import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {}, db: {} }));

import { buildPostUnit } from '#lib/server/documents/content-retrieval.ts';
import { buildPostContext, buildSourceMaterial } from '#lib/server/ai-chat/text-about.ts';
import { isUnnamed } from '#lib/server/texts/unnamed.ts';

describe('buildPostUnit', () => {
	const base = {
		id: 7,
		title: 'Moving off cron',
		summary: 'Why a queue beat a batch job.',
		content: 'We moved card captures to a queue.',
		status: 'published',
		subject: 'Payments migration'
	};

	it('cites a published post as one that may be linked', () => {
		const unit = buildPostUnit(base)!;
		expect(unit.type).toBe('post');
		expect(unit.context).toBe('blog post about Payments migration');
		expect(unit.citation).toMatch(/published on their portfolio/);
	});

	it('cites a draft as notes that must not be linked', () => {
		const unit = buildPostUnit({ ...base, status: 'draft' })!;
		expect(unit.citation).toMatch(/unpublished draft/);
		expect(unit.citation).toMatch(/never link/);
	});

	it('skips a post with no body', () => {
		expect(buildPostUnit({ ...base, content: '  ' })).toBeNull();
	});
});

describe('post prompt inputs', () => {
	it('treats the placeholder title as no title', () => {
		expect(isUnnamed('New post')).toBe(true);
		expect(isUnnamed('Moving off cron')).toBe(false);
		expect(buildPostContext({ title: 'New post', summary: null, subject: null })).toContain(
			'(not named yet)'
		);
	});

	it('says plainly when there is no material, which is when the prompt must ask for it', () => {
		expect(buildSourceMaterial(null, '')).toMatch(/^\(None\./);
		const material = buildSourceMaterial('my draft', '### Their STAR story "X"\n\nstuff');
		expect(material).toContain('### Their draft so far\n\nmy draft');
		expect(material).toContain('Their STAR story');
	});
});
