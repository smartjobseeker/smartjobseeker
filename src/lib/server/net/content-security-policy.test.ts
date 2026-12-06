import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	baseDirectives,
	runtimeSources,
	SVELTE_EVENT_CAPTURE,
	SVELTE_EVENT_CAPTURE_HASH,
	withRuntimeSources
} from './content-security-policy';

describe('baseDirectives', () => {
	it('lets no inline script run', () => {
		expect(baseDirectives['script-src']).not.toContain('unsafe-inline');
		expect(baseDirectives['default-src']).toEqual(['self']);
		// Without a script-src-elem of its own, script elements follow script-src.
		expect(baseDirectives).not.toHaveProperty('script-src-elem');
	});

	it('allows only the one inline handler Svelte writes, by its hash', () => {
		const hash = createHash('sha256').update(SVELTE_EVENT_CAPTURE).digest('base64');
		expect(SVELTE_EVENT_CAPTURE_HASH).toBe(`sha256-${hash}`);
		expect(baseDirectives['script-src-attr']).toEqual(['unsafe-hashes', SVELTE_EVENT_CAPTURE_HASH]);
	});

	it('keeps plugins out, and the page out of other sites frames', () => {
		expect(baseDirectives['object-src']).toEqual(['none']);
		expect(baseDirectives['base-uri']).toEqual(['self']);
		expect(baseDirectives['frame-ancestors']).toEqual(['self']);
	});
});

describe('the inline script in app.html', () => {
	// A script without the nonce is refused by the policy, and the theme then
	// flashes light on every load for someone who chose dark.
	it('carries the nonce', () => {
		const shell = readFileSync('src/app.html', 'utf-8');
		const inline = shell.match(/<script\b[^>]*>/g) ?? [];
		expect(inline.length).toBeGreaterThan(0);
		for (const tag of inline) {
			expect(tag).toContain('nonce="%sveltekit.nonce%"');
		}
	});
});

describe('the unit test config', () => {
	// A bare `sveltekit()` there rewrites what the running dev server reads, and
	// the dev server then sends no policy at all until it restarts.
	it('loads SvelteKit with the options the app is built with', () => {
		expect(readFileSync('vitest.config.ts', 'utf-8')).toContain('sveltekit(kitConfig())');
		expect(readFileSync('vite.config.ts', 'utf-8')).toContain('sveltekit(kitConfig())');
	});
});

describe('runtimeSources', () => {
	it('is empty for an instance without analytics or an error tracker', () => {
		expect(runtimeSources({})).toEqual({ script: [], connect: [] });
		expect(runtimeSources({ analyticsUrl: '', errorTrackerDsn: '' })).toEqual({
			script: [],
			connect: []
		});
	});

	it('takes the origin of each address, without the key or the path', () => {
		expect(
			runtimeSources({
				analyticsUrl: 'https://stats.example.com/',
				errorTrackerDsn: 'https://abc123@errors.example.com/4'
			})
		).toEqual({
			script: ['https://stats.example.com'],
			connect: ['https://stats.example.com', 'https://errors.example.com']
		});
	});

	it('adds the hot-reload socket of a dev server, and nothing that is not a hostname', () => {
		expect(runtimeSources({ hotReloadHost: 'dev.example.com' }).connect).toEqual([
			'wss://dev.example.com'
		]);
		expect(runtimeSources({ hotReloadHost: 'dev.example.com; script-src *' }).connect).toEqual([]);
		expect(runtimeSources({ hotReloadHost: undefined }).connect).toEqual([]);
	});

	it('ignores a value that is not a web address', () => {
		for (const value of [
			'not a url',
			'javascript:alert(1)',
			'https://a.example.com; script-src *'
		]) {
			const sources = runtimeSources({ analyticsUrl: value, errorTrackerDsn: value });
			for (const source of [...sources.script, ...sources.connect]) {
				expect(source).toMatch(/^https?:\/\/[a-z0-9.-]+(:\d+)?$/);
			}
		}
		expect(runtimeSources({ analyticsUrl: 'not a url' }).script).toEqual([]);
		expect(runtimeSources({ analyticsUrl: 'javascript:alert(1)' }).script).toEqual([]);
	});
});

describe('withRuntimeSources', () => {
	const header =
		"default-src 'self'; script-src 'self' 'nonce-abc'; connect-src 'self'; img-src 'self' data:";
	const sources = {
		script: ['https://stats.example.com'],
		connect: ['https://stats.example.com', 'https://errors.example.com']
	};

	it('appends to script-src and connect-src and leaves the rest alone', () => {
		expect(withRuntimeSources(header, sources)).toBe(
			"default-src 'self'; script-src 'self' 'nonce-abc' https://stats.example.com; " +
				"connect-src 'self' https://stats.example.com https://errors.example.com; img-src 'self' data:"
		);
	});

	it('changes nothing when there is nothing to add', () => {
		expect(withRuntimeSources(header, { script: [], connect: [] })).toBe(header);
	});

	it('does not name a source twice', () => {
		const once = withRuntimeSources(header, sources);
		expect(withRuntimeSources(once, sources)).toBe(once);
	});

	it('does not add a directive the header lacks', () => {
		expect(withRuntimeSources("default-src 'self'", sources)).toBe("default-src 'self'");
	});

	it('does not touch script-src-attr or script-src-elem', () => {
		const strict = "script-src 'self'; script-src-attr 'none'; script-src-elem 'self'";
		expect(withRuntimeSources(strict, sources)).toBe(
			"script-src 'self' https://stats.example.com; script-src-attr 'none'; script-src-elem 'self'"
		);
	});
});
