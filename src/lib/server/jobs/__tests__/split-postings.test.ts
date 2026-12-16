/**
 * The split's rules, without a model: how its line ranges become postings,
 * and what happens when it is skipped, fails or finds nothing. Whether the
 * model draws the ranges well is the `split-job-postings` llm:smoke cases.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRunProfileAiChat = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({
	runProfileAiChat: mockRunProfileAiChat
}));

const { MAX_POSTINGS, numberLines, segmentsFromRanges, splitPostings, SKIP_BELOW_CHARS } =
	await import('../split-postings');

const lines = [
	'Hi Alex,',
	'',
	'Data Engineer',
	'Acme Corp',
	'',
	'Product Designer',
	'Globex',
	'Bye'
];

beforeEach(() => vi.clearAllMocks());

describe('numberLines', () => {
	it('numbers every line from 1, blank ones too', () => {
		expect(numberLines(['a', '', 'b'])).toBe('1| a\n2| \n3| b');
	});
});

describe('segmentsFromRanges', () => {
	it('cuts the text at the ranges, keeping the lines as given', () => {
		const segments = segmentsFromRanges(lines, [
			{ start_line: 3, end_line: 4, title: 'Data Engineer' },
			{ start_line: 6, end_line: 7, title: ' Product Designer ' }
		]);
		expect(segments).toEqual([
			{ text: 'Data Engineer\nAcme Corp', title: 'Data Engineer', startLine: 3, endLine: 4 },
			{ text: 'Product Designer\nGlobex', title: 'Product Designer', startLine: 6, endLine: 7 }
		]);
	});

	it('puts ranges in order and drops one that overlaps the one before', () => {
		const segments = segmentsFromRanges(lines, [
			{ start_line: 6, end_line: 7, title: null },
			{ start_line: 3, end_line: 6, title: null },
			{ start_line: 5, end_line: 8, title: null }
		]);
		expect(segments.map((s) => [s.startLine, s.endLine])).toEqual([[3, 6]]);
	});

	it('drops ranges that are not whole lines of the text, and clips one past the end', () => {
		const segments = segmentsFromRanges(lines, [
			{ start_line: 0, end_line: 2, title: null },
			{ start_line: 4, end_line: 3, title: null },
			{ start_line: 2.5, end_line: 4, title: null },
			{ start_line: '6', end_line: 'x', title: null },
			{ start_line: 20, end_line: 30, title: null },
			{ start_line: 7, end_line: 99, title: null }
		]);
		expect(segments.map((s) => [s.startLine, s.endLine])).toEqual([[7, 8]]);
	});

	it('drops a range of blank lines', () => {
		expect(segmentsFromRanges(lines, [{ start_line: 2, end_line: 2, title: 'x' }])).toEqual([]);
	});
});

describe('splitPostings', () => {
	// Long enough to ask about: the filler is a line of its own after the text.
	const long = (body: string) => `${body}\n${'.'.repeat(SKIP_BELOW_CHARS)}`;

	it('does not ask about short text', async () => {
		const result = await splitPostings('Data Engineer\nAcme Corp', 12);
		expect(mockRunProfileAiChat).not.toHaveBeenCalled();
		expect(result).toMatchObject({ how: 'short', dropped: 0 });
		expect(result.segments).toHaveLength(1);
	});

	it('sends the lines numbered and cuts at the answer', async () => {
		mockRunProfileAiChat.mockResolvedValue({
			success: true,
			response: {
				postings: [
					{ start_line: 3, end_line: 4, title: 'Data Engineer' },
					{ start_line: 6, end_line: 7, title: 'Product Designer' }
				]
			}
		});
		const text = long(lines.join('\n'));
		const result = await splitPostings(text, 12);
		expect(mockRunProfileAiChat).toHaveBeenCalledWith(12, 'split_job_postings', {
			numberedText: expect.stringContaining('3| Data Engineer\n4| Acme Corp')
		});
		expect(result.how).toBe('model');
		expect(result.segments.map((s) => s.title)).toEqual(['Data Engineer', 'Product Designer']);
	});

	it('keeps the text whole when the call fails or no range holds', async () => {
		mockRunProfileAiChat.mockResolvedValue({ success: false, response: null, message: 'down' });
		const failed = await splitPostings(long('one posting'), 12);
		expect(failed).toMatchObject({ how: 'fallback' });
		expect(failed.segments[0].text).toBe(long('one posting'));

		mockRunProfileAiChat.mockResolvedValue({
			success: true,
			response: { postings: [{ start_line: 40, end_line: 50 }] }
		});
		expect((await splitPostings(long('one posting'), 12)).how).toBe('fallback');
	});

	it('says so when the model finds no posting at all', async () => {
		mockRunProfileAiChat.mockResolvedValue({ success: true, response: { postings: [] } });
		expect(await splitPostings(long('a newsletter'), 12)).toEqual({
			segments: [],
			how: 'none',
			dropped: 0
		});
	});

	it('keeps the first fifty and counts the rest', async () => {
		const many = Array.from({ length: MAX_POSTINGS + 3 }, (_, i) => `Role ${i + 1}`);
		mockRunProfileAiChat.mockResolvedValue({
			success: true,
			response: { postings: many.map((_, i) => ({ start_line: i + 1, end_line: i + 1 })) }
		});
		const result = await splitPostings(long(many.join('\n')), 12);
		expect(result.segments).toHaveLength(MAX_POSTINGS);
		expect(result.dropped).toBe(3);
	});
});
