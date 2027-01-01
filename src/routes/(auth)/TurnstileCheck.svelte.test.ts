import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import TurnstileCheck from './TurnstileCheck.svelte';

const turnstile = { render: vi.fn((..._: unknown[]) => 'widget-1'), reset: vi.fn() };
let shown: ReturnType<typeof mount> | undefined;

function show() {
	const props = $state({ siteKey: 'site-key', token: '' });
	shown = mount(TurnstileCheck, { target: document.body, props });
	flushSync();
	return { props, check: shown as unknown as { reset: () => void } };
}

const options = () =>
	turnstile.render.mock.calls[0][1] as Record<string, unknown> & {
		callback: (token: string) => void;
	};

beforeEach(() => void vi.clearAllMocks());
afterEach(async () => {
	if (shown) await unmount(shown);
	document.head.innerHTML = '';
	vi.unstubAllGlobals();
});

it('hands on the token, and asks anew after a submit', () => {
	vi.stubGlobal('turnstile', turnstile);
	const { props, check } = show();
	expect(options().sitekey).toBe('site-key');
	options().callback('from-the-widget');
	expect(props.token).toBe('from-the-widget');
	check.reset();
	expect(props.token).toBe('');
	expect(turnstile.reset).toHaveBeenCalledWith('widget-1');
});

it('fetches the script first where no page did', () => {
	show();
	const script = document.head.querySelector('script')!;
	expect(script.src).toContain('challenges.cloudflare.com/turnstile');
	vi.stubGlobal('turnstile', turnstile);
	script.onload!(new Event('load'));
	expect(turnstile.render).toHaveBeenCalledOnce();
});
