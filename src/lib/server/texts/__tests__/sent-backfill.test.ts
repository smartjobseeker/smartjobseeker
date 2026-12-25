/** Which version is taken for the one that went out, and when that is left open. */
import { describe, expect, it } from 'vitest';
import {
	sentVersionAfterTheFact,
	type SentApplication,
	type TextToMark
} from '../sent-backfill.ts';

const at = (value: string) => new Date(`${value}Z`);

const application = (over: Partial<SentApplication> = {}): SentApplication => ({
	sentOn: '2026-05-10',
	status: 'applying',
	step: 'Applied',
	log: [
		{ at: at('2026-05-01T09:00'), status: 'applying', step: 'Preparing' },
		{ at: at('2026-05-10T12:00'), status: 'applying', step: 'Applied' }
	],
	...over
});

const version = (id: number, content: string, made: string, over = {}) => ({
	id,
	content,
	made: at(made),
	final: false,
	sent_on: null,
	waiting: false,
	...over
});

const text = (over: Partial<TextToMark> = {}): TextToMark => ({
	text: 'Second',
	changed: null,
	versions: [version(1, 'First', '2026-05-02T10:00'), version(2, 'Second', '2026-05-03T10:00')],
	...over
});

const unclear = { unclear: expect.any(String) };

describe('sentVersionAfterTheFact', () => {
	it('names the version the text said when the application went out', () => {
		expect(sentVersionAfterTheFact(application(), text())).toEqual({ version: 2 });
	});

	it('names the older version the applicant picked over a newer one', () => {
		const versions = [
			version(1, 'First', '2026-05-02T10:00', { final: true }),
			version(2, 'Second', '2026-05-03T10:00')
		];
		expect(sentVersionAfterTheFact(application(), text({ text: 'First', versions }))).toEqual({
			version: 1
		});
	});

	it('leaves a text that has a sent version alone', () => {
		const versions = [version(1, 'Second', '2026-05-02T10:00', { sent_on: '2026-05-04' })];
		expect(sentVersionAfterTheFact(application(), text({ versions }))).toBeNull();
	});

	it.each([
		['written after it', { versions: [version(1, 'Second', '2026-05-11T10:00')] }],
		['picked after it', { changed: at('2026-05-12T10:00') }],
		['changed later on the day itself', { changed: at('2026-05-10T12:01') }],
		['not what any version says', { text: 'Something else' }],
		['one of two cover letters', { hasRival: true }]
	])('leaves open a text %s', (_, over) => {
		expect(sentVersionAfterTheFact(application(), text(over))).toEqual(unclear);
	});

	it('takes a change on the day itself that came before the move to applied', () => {
		const changed = at('2026-05-10T11:59');
		expect(sentVersionAfterTheFact(application(), text({ changed }))).toEqual({ version: 2 });
		const log = application().log.slice(0, 1);
		expect(sentVersionAfterTheFact(application({ log }), text({ changed }))).toEqual(unclear);
	});

	it('leaves open an application whose date came from closing it', () => {
		const closed = application({
			status: 'withdrawn',
			step: null,
			log: [{ at: at('2026-05-10T12:00'), status: 'withdrawn', step: null }]
		});
		expect(sentVersionAfterTheFact(closed, text())).toEqual(unclear);
	});

	it('leaves open an application that is back at preparing', () => {
		expect(sentVersionAfterTheFact(application({ step: 'Preparing' }), text())).toEqual(unclear);
	});

	it('leaves open an application that was interviewing before its sent date', () => {
		const log = [{ at: at('2026-05-05T12:00'), status: 'interviewing', step: null }];
		expect(sentVersionAfterTheFact(application({ log }), text())).toEqual(unclear);
	});

	it('takes only a text with one wording when an interview filled the date in', () => {
		const invited = application({
			status: 'interviewing',
			step: null,
			log: [{ at: at('2026-05-10T12:00'), status: 'interviewing', step: null }]
		});
		expect(sentVersionAfterTheFact(invited, text())).toEqual(unclear);
		const versions = [version(2, 'Second', '2026-05-03T10:00')];
		expect(sentVersionAfterTheFact(invited, text({ versions }))).toEqual({ version: 2 });
	});
});
