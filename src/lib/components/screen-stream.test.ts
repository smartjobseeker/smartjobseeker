import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followScreen } from './screen-stream.ts';

/** An `EventSource` the test answers for. */
class FakeSource {
	static readonly CLOSED = 2;
	static all: FakeSource[] = [];
	readyState = 0;
	onopen: (() => void) | null = null;
	onmessage: ((e: { data: string }) => void) | null = null;
	onerror: (() => void) | null = null;
	readonly named: Record<string, (e: { data: string }) => void> = {};
	addEventListener(name: string, listener: (e: { data: string }) => void) {
		this.named[name] = listener;
	}
	constructor(readonly url: string) {
		FakeSource.all.push(this);
	}
	close() {
		this.readyState = 2;
	}
	/** An answer that is not a stream, after which a browser gives up. */
	refuse() {
		this.readyState = 2;
		this.onerror?.();
	}
	/** A stream that ended, which the browser opens again by itself. */
	drop() {
		this.readyState = 0;
		this.onerror?.();
	}
	accept() {
		this.readyState = 1;
		this.onopen?.();
	}
}

let page: EventTarget & { visibilityState: string };

function show(state: 'visible' | 'hidden') {
	page.visibilityState = state;
	page.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
	vi.useFakeTimers();
	FakeSource.all = [];
	page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
	vi.stubGlobal('document', page);
	vi.stubGlobal('EventSource', FakeSource);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('followScreen', () => {
	it('shows each picture as an image URL', () => {
		const frames: string[] = [];
		const stop = followScreen(7, true, (src) => frames.push(src));
		expect(FakeSource.all[0].url).toBe('/api/tunnel/screencast/7/stream?pace=steer');
		FakeSource.all[0].onmessage?.({ data: 'QQ==' });
		expect(frames).toEqual(['data:image/jpeg;base64,QQ==']);
		stop();
	});

	it('passes on that there is nothing to show', () => {
		const onNothing = vi.fn();
		const stop = followScreen(7, false, () => {}, onNothing);
		FakeSource.all[0].named.nothing({ data: '' });
		FakeSource.all[0].named.nothing({ data: 'taken-back' });
		expect(onNothing.mock.calls).toEqual([[false], [true]]);
		stop();
	});

	it('asks again after a refusal, waiting longer each time until one opens', () => {
		const stop = followScreen(7, false, () => {});
		FakeSource.all[0].refuse();
		vi.advanceTimersByTime(1_999);
		expect(FakeSource.all).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(FakeSource.all).toHaveLength(2);

		FakeSource.all[1].refuse();
		vi.advanceTimersByTime(2_000);
		expect(FakeSource.all).toHaveLength(2);
		vi.advanceTimersByTime(2_000);
		expect(FakeSource.all).toHaveLength(3);

		FakeSource.all[2].accept();
		FakeSource.all[2].refuse();
		vi.advanceTimersByTime(2_000);
		expect(FakeSource.all).toHaveLength(4);
		stop();
	});

	it('leaves a stream that ended to the browser', () => {
		const stop = followScreen(7, false, () => {});
		FakeSource.all[0].drop();
		vi.advanceTimersByTime(120_000);
		expect(FakeSource.all).toHaveLength(1);
		stop();
	});

	it('does not ask while the tab is hidden, or once stopped', () => {
		const stop = followScreen(7, false, () => {});
		FakeSource.all[0].refuse();
		show('hidden');
		vi.advanceTimersByTime(120_000);
		expect(FakeSource.all).toHaveLength(1);

		show('visible');
		expect(FakeSource.all).toHaveLength(2);
		FakeSource.all[1].refuse();
		stop();
		vi.advanceTimersByTime(120_000);
		expect(FakeSource.all).toHaveLength(2);
	});
});
