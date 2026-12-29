import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';
import { alias, kitConfig } from './vite.config.ts';

// Two test projects so we can run server-side tests in node and Svelte
// component tests in jsdom (the latter need the `browser` resolve condition
// so Svelte's client build, not its server build, is imported).
export default defineConfig({
	// The dev server's own options, not a bare `sveltekit()`: see `kitConfig`.
	plugins: [sveltekit(kitConfig())],
	resolve: { alias },
	test: {
		// The dev container has real keys. Without this a test of a failure files it
		// in GlitchTip: 315 times for one test by 2026-12-25. Tests that need a
		// value set their own.
		env: {
			SENTRY_DSN: '',
			PUBLIC_SENTRY_DSN: '',
			LANGFUSE_PUBLIC_KEY: '',
			LANGFUSE_SECRET_KEY: ''
		},
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json', 'html'],
			exclude: [
				'node_modules/**',
				'generated/**',
				'.svelte-kit/**',
				'**/*.config.ts',
				'**/*.config.js',
				'**/test-utils/**',
				'**/__tests__/**',
				'**/vitest.setup.ts'
			]
		},
		projects: [
			{
				extends: true,
				test: {
					name: 'server',
					environment: 'node',
					exclude: ['e2e/**', 'node_modules/**', 'src/**/*.svelte.{test,spec}.{js,ts}'],
					setupFiles: ['./vitest.setup.ts'],
					pool: 'forks'
				}
			},
			{
				extends: true,
				resolve: { conditions: ['browser'] },
				test: {
					name: 'client',
					environment: 'jsdom',
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					setupFiles: ['./vitest.setup.client.ts'],
					pool: 'forks'
				}
			}
		]
	}
});
