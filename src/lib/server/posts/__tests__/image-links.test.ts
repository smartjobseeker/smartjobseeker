import { describe, expect, it } from 'vitest';
import { bodyImageIds, relinkPostImages } from '../image-links';

const A = '11111111-2222-3333-4444-555555555555';
const B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const C = '99999999-8888-7777-6666-555555555555';

describe('bodyImageIds', () => {
	it('finds each picture the body links, once, in order', () => {
		const body = `Intro\n\n![A diagram](/assets/${A})\n\n![](/assets/${B}) and ![again](/assets/${A})`;
		expect(bodyImageIds(body)).toEqual([A, B]);
	});

	it('ignores plain links and pictures from elsewhere', () => {
		const body = `[a link](/assets/${A}) ![pixel](https://tracker.example/${B}.gif)`;
		expect(bodyImageIds(body)).toEqual([]);
	});

	it('reads ids case-insensitively and reports them lower-case', () => {
		expect(bodyImageIds(`![x](/assets/${B.toUpperCase()})`)).toEqual([B]);
	});

	it('is empty for no body', () => {
		expect(bodyImageIds(null)).toEqual([]);
	});
});

describe('relinkPostImages', () => {
	it('points every link at the new rendition', () => {
		const body = `![one](/assets/${A})\n![two](/assets/${A})`;
		expect(relinkPostImages(body, [{ source: A, id: C }])).toBe(
			`![one](/assets/${C})\n![two](/assets/${C})`
		);
	});

	it('leaves a link it has no new id for as it was', () => {
		const body = `![one](/assets/${A}) ![two](/assets/${B})`;
		expect(relinkPostImages(body, [{ source: A, id: C }])).toBe(
			`![one](/assets/${C}) ![two](/assets/${B})`
		);
	});

	it('returns the body untouched when there is nothing to swap', () => {
		expect(relinkPostImages('text', [])).toBe('text');
		expect(relinkPostImages(null, [{ source: A, id: C }])).toBeNull();
	});
});
