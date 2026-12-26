import { describe, expect, it } from 'vitest';
import { screenStream, TAKEN_BACK } from './device-screen.ts';

const A = Buffer.from('picture A');
const B = Buffer.from('picture B');

/** Everything the stream says until it ends. */
async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
	let text = '';
	const decoder = new TextDecoder();
	for await (const chunk of stream) text += decoder.decode(chunk);
	return text;
}

/** The pictures the stream sent, decoded. */
function pictures(text: string): string[] {
	return [...text.matchAll(/^data: (.+)$/gm)].map((m) => Buffer.from(m[1], 'base64').toString());
}

describe('screenStream', () => {
	it('says that the owner of the device took the browser back', async () => {
		const answers = [A, TAKEN_BACK, TAKEN_BACK] as const;
		let asked = 0;
		const text = await readAll(
			screenStream(1, 'user-1', {
				everyMs: 1,
				lifetimeMs: 50,
				fetchFrame: async () => answers[Math.min(asked++, 2)]
			})
		);
		expect(text).toContain('event: nothing\ndata: taken-back\n\n');
	});

	it('sends each new picture once, skipping repeats, empty answers and failures', async () => {
		const answers: Array<Buffer | null | Error> = [A, A, null, new Error('tunnel down'), B, B, A];
		let asked = 0;
		const text = await readAll(
			screenStream(1, 'user-1', {
				everyMs: 1,
				lifetimeMs: 100,
				fetchFrame: async () => {
					const answer = answers[asked++] ?? null;
					if (answer instanceof Error) throw answer;
					return answer;
				}
			})
		);

		expect(text.startsWith('retry: 1000\n\n')).toBe(true);
		expect(pictures(text)).toEqual(['picture A', 'picture B', 'picture A']);
	});

	it('ends when its lifetime is up, so the browser reconnects and is checked again', async () => {
		const text = await readAll(
			screenStream(1, 'user-1', { everyMs: 5, lifetimeMs: 30, fetchFrame: async () => A })
		);
		expect(pictures(text)).toEqual(['picture A']);
	});

	it('stops asking the device once the browser goes away', async () => {
		let asked = 0;
		const stream = screenStream(1, 'user-1', {
			everyMs: 5,
			lifetimeMs: 10_000,
			fetchFrame: async () => {
				asked++;
				return Buffer.from(`picture ${asked}`);
			}
		});
		const reader = stream.getReader();
		await reader.read(); // retry line
		await reader.read(); // first picture
		await reader.cancel();
		const askedAtCancel = asked;
		await new Promise((r) => setTimeout(r, 50));
		expect(asked - askedAtCancel).toBeLessThanOrEqual(1);
	});

	it('stops asking while the browser has not taken the last picture', async () => {
		let asked = 0;
		const stream = screenStream(1, 'user-1', {
			everyMs: 1,
			lifetimeMs: 10_000,
			fetchFrame: async () => Buffer.from(`picture ${++asked}`)
		});
		// Nobody reads: the first picture waits, and no more are taken.
		await new Promise((r) => setTimeout(r, 50));
		expect(asked).toBe(1);

		const reader = stream.getReader();
		await reader.read(); // retry line
		await reader.read(); // first picture
		await reader.read(); // the next one, taken once there was room
		expect(asked).toBeGreaterThan(1);
		await reader.cancel();
	});

	it('says something now and then on a quiet stream', async () => {
		const text = await readAll(
			screenStream(1, 'user-1', {
				everyMs: 2,
				lifetimeMs: 40,
				keepaliveMs: 10,
				fetchFrame: async () => null
			})
		);
		expect(text).toContain(': still here\n\n');
		expect(pictures(text)).toEqual([]);
	});

	it('says once when there is nothing to show, and shows the next picture', async () => {
		const answers = [A, null, null, null, null, A];
		const text = await readAll(
			screenStream(1, 'user-1', {
				everyMs: 1,
				lifetimeMs: 60,
				fetchFrame: async () => (answers.length > 0 ? (answers.shift() ?? null) : A)
			})
		);
		expect(text.match(/^event: nothing$/gm)).toHaveLength(1);
		expect(pictures(text)).toEqual(['picture A', 'picture A']);
	});

	it('asks for the pictures of the person who is watching', async () => {
		const asked = new Set<string>();
		await readAll(
			screenStream(1, 'user-1', {
				everyMs: 5,
				lifetimeMs: 10,
				fetchFrame: async (_device, userId) => {
					asked.add(userId);
					return null;
				}
			})
		);
		expect([...asked]).toEqual(['user-1']);
	});
});
