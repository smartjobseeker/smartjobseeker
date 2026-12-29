import { describe, expect, it } from 'vitest';
import { renderPostMarkdown } from '../post-markdown';
import { renderSafeMarkdown } from '../safe-markdown';

const PICTURE = '/assets/0a1b2c3d-1111-4222-8333-444455556666';

describe('images in rendered text (SEC-068)', () => {
	it.each([
		'/logout',
		'/demo/abc',
		'/api/anything',
		'https://example.com/pixel.png',
		`${PICTURE}/..`
	])('shows %s as its words and asks the browser for nothing', (src) => {
		const html = renderSafeMarkdown(`Before ![a picture](${src}) after`);
		expect(html).not.toContain('<img');
		expect(html).toContain('Before a picture after');
	});

	it('shows a picture of the app', () => {
		expect(renderSafeMarkdown(`![A "diagram"](${PICTURE})`)).toContain(
			`<img src="${PICTURE}" alt="A &quot;diagram&quot;">`
		);
	});

	it('takes an image by reference the same way', () => {
		expect(renderSafeMarkdown('![x][a]\n\n[a]: /logout')).not.toContain('<img');
	});
});

describe('text after a raw HTML tag (SEC-094)', () => {
	const renderers = {
		app: (md: string) => renderSafeMarkdown(md),
		post: (md: string) => renderPostMarkdown(md, { indexable: false })
	};

	describe.each(Object.entries(renderers))('%s', (_, render) => {
		it.each(['pre', 'code', 'kbd', 'script'])('stays text after an open <%s>', (tag) => {
			const html = render(`a <${tag}> <img src=/logout onerror=alert(1) //`);
			expect(html).not.toContain('<img');
			expect(html).toContain('&lt;img src=/logout');
		});

		it('is escaped once', () => {
			expect(render('a & b, 1 < 2, &amp; and &lt;')).toBe(
				'<p>a &amp; b, 1 &lt; 2, &amp; and &lt;</p>\n'
			);
		});

		it('keeps the formatting around it', () => {
			expect(render('- **a** & `b`')).toContain('<li><strong>a</strong> &amp; <code>b</code></li>');
		});
	});
});
