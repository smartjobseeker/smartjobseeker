import { describe, expect, it } from 'vitest';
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
