import { describe, expect, it } from 'vitest';
import { plainExcerpt, renderPostMarkdown } from './post-markdown';
import { isRenditionPath } from './safe-markdown';

const RENDITION = '/assets/0b7c1f2e-3d4a-4b5c-8d6e-7f8091a2b3c4';

describe('renderPostMarkdown', () => {
	it('escapes raw HTML to inert text', () => {
		const html = renderPostMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>', {
			indexable: true
		});
		expect(html).not.toContain('<script');
		expect(html).not.toContain('<img src=x');
		expect(html).toContain('&lt;script&gt;');
	});

	it('marks links as user content, and nofollow unless the post may be indexed', () => {
		const md = '[my repo](https://github.com/example/repo)';
		expect(renderPostMarkdown(md, { indexable: false })).toContain('rel="ugc nofollow noopener"');
		const indexed = renderPostMarkdown(md, { indexable: true });
		expect(indexed).toContain('rel="ugc noopener"');
		expect(indexed).not.toContain('nofollow');
	});

	it('drops a link whose scheme is not allowed, keeping its text', () => {
		const html = renderPostMarkdown('[click](javascript:alert(1))', { indexable: true });
		expect(html).not.toContain('href');
		expect(html).toContain('click');
	});

	it('renders only our own renditions as images', () => {
		const ours = renderPostMarkdown(`![diagram](${RENDITION})`, { indexable: true });
		expect(ours).toContain(`<img src="${RENDITION}"`);
		// A pasted URL would hotlink, and a tracking pixel would log every reader.
		const theirs = renderPostMarkdown('![pixel](https://tracker.example/p.gif)', {
			indexable: true
		});
		expect(theirs).not.toContain('<img');
		expect(theirs).toContain('pixel');
	});

	it('starts headings at h2, under the page title', () => {
		const html = renderPostMarkdown('# Section\n\n## Sub', { indexable: true });
		expect(html).toContain('<h2>Section</h2>');
		expect(html).toContain('<h3>Sub</h3>');
		expect(html).not.toContain('<h1>');
	});
});

describe('isRenditionPath', () => {
	it('accepts a rendition path and nothing that only resembles one', () => {
		expect(isRenditionPath(RENDITION)).toBe(true);
		expect(isRenditionPath(`${RENDITION}?x=1`)).toBe(false);
		expect(isRenditionPath('/assets/../uploads/secret')).toBe(false);
		expect(isRenditionPath(`https://evil.example${RENDITION}`)).toBe(false);
		expect(isRenditionPath(null)).toBe(false);
	});
});

describe('plainExcerpt', () => {
	it('drops markdown and cuts at a word', () => {
		const md =
			'## Why\n\nWe moved **card captures** to a [queue](https://x.example). ' + 'word '.repeat(80);
		const out = plainExcerpt(md, 60);
		expect(out).not.toMatch(/[#*[\]]/);
		expect(out.startsWith('Why We moved card captures to a queue.')).toBe(true);
		expect(out.endsWith('…')).toBe(true);
		expect(out.length).toBeLessThanOrEqual(61);
	});
});
