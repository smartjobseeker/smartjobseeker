import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));

import { readJson } from '../api-helpers';

/** A body that arrives in parts, with no length named, and counts what was asked for. */
function chunked(parts: Uint8Array[]) {
	let sent = 0;
	const body = new ReadableStream<Uint8Array>(
		{
			pull(controller) {
				if (sent === parts.length) controller.close();
				else controller.enqueue(parts[sent++]);
			}
		},
		{ highWaterMark: 0 }
	);
	const request = new Request('http://app/', {
		method: 'PUT',
		body,
		duplex: 'half'
	} as RequestInit);
	return { request, sent: () => sent };
}
const bytes = (text: string) => new TextEncoder().encode(text);

describe('readJson', () => {
	it('reads a character that is split over two parts', async () => {
		const all = bytes('{"content":"€"}');
		const { request } = chunked([all.slice(0, 13), all.slice(13)]);
		expect(await readJson(request, 100)).toEqual({ content: '€' });
	});

	it('takes a body of exactly the limit', async () => {
		const { request } = chunked([bytes('"12345678"')]);
		expect(await readJson(request, 10)).toBe('12345678');
	});

	it('refuses a named length over the limit without reading', async () => {
		const { request, sent } = chunked([bytes('"12"')]);
		request.headers.set('content-length', '11');
		await expect(readJson(request, 10)).rejects.toMatchObject({ status: 413 });
		expect(sent()).toBe(0);
	});

	it('stops at the limit when no length was named', async () => {
		const { request, sent } = chunked(Array.from({ length: 50 }, () => bytes('xxxx')));
		await expect(readJson(request, 10)).rejects.toMatchObject({ status: 413 });
		expect(sent()).toBe(3);
	});

	it.each([[[]], [[bytes('{"content":')]]])('answers 400 to what is not JSON', async (parts) => {
		await expect(readJson(chunked(parts).request, 100)).rejects.toMatchObject({ status: 400 });
	});
});
