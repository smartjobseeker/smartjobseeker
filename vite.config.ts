import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { sentrySvelteKit } from '@sentry/sveltekit/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { baseDirectives, type KitOptions } from './src/lib/server/net/content-security-policy.ts';

/**
 * SvelteKit's own options (SvelteKit 3 takes them here; there is no
 * svelte.config.js). `vitest.config.ts` passes the same ones: every run of the
 * plugin writes them to `.svelte-kit/generated`, which a running dev server
 * reads, so a test run with other options changes the server under it. With a
 * bare `sveltekit()` there, the first unit test run switched the dev server's
 * page policy off until its next restart.
 *
 * For the same reason nothing here may depend on the environment: a test run
 * started with `docker compose exec` does not have the dev server's variables.
 */
export function kitConfig(): KitOptions {
	return {
		preprocess: vitePreprocess(),
		adapter: adapter(),
		// The page policy, see `content-security-policy.ts`. No 'unsafe-inline'
		// for scripts, so SvelteKit signs its own inline script with a nonce per
		// response; the request hook adds what the instance's settings name
		// (analytics, error tracker).
		csp: { mode: 'auto', directives: baseDirectives },
		// Turns SvelteKit's cross-site form check off, because it cannot leave out
		// the one endpoint that must take a form from another server. The request
		// hook makes the same check for everything else: see
		// `src/lib/server/net/cross-site-form.ts`.
		csrf: { trustedOrigins: ['*'] }
	};
}

/**
 * The icons, from our own component: the library's never changes an icon it has
 * drawn (src/lib/components/icon). `paths` in tsconfig.json says the same to the
 * type check, and `vitest.config.ts` passes this on to the tests.
 */
export const alias = [
	{
		find: /^@fortawesome\/svelte-fontawesome$/,
		replacement: fileURLToPath(new URL('./src/lib/components/icon/index.ts', import.meta.url))
	}
];

export default defineConfig({
	resolve: { alias },
	plugins: [
		tailwindcss(),
		// No build-time instrumentation: Sentry 11 would move pg, ioredis and the
		// @langchain packages into ssr.noExternal to instrument them, bundling a
		// second copy beside the external packages that import them. Nothing here
		// records spans (tracesSampleRate 0), so it would buy nothing.
		sentrySvelteKit({ autoInstrument: false, buildTimeInstrumentation: false }),
		sveltekit(kitConfig())
	],
	ssr: {
		// Keep CJS packages external so Node loads them natively instead of
		// bundling require() calls into the ESM server build.
		//
		// pdf-parse v2 ships an ESM `exports` map that vite's SSR resolver fails
		// to resolve ("Failed to resolve entry for package pdf-parse"); leaving it
		// external lets Node resolve the exports map natively (used lazily in
		// src/lib/server/resume/text-extractor.ts for CV upload).
		external: ['cheerio', 'drizzle-orm', 'bullmq', 'pdf-parse'],
		// @xyflow/svelte ships uncompiled .svelte files in dist. Vite's svelte
		// plugin normally spots those via the package's `svelte` export condition
		// and pulls it in automatically, but Sentry 10's import-in-the-middle hook
		// got the load first and handed it to Node, which has no idea what a
		// .svelte file is — the route 500ed on SSR with ERR_UNKNOWN_FILE_EXTENSION.
		// Sentry 11's load hooks are off (monitoring/sentry.ts); naming it here
		// still keeps the transform with Vite, where it belongs.
		noExternal: ['@xyflow/svelte']
	},
	server: {
		allowedHosts: [
			'app', // In Docker Compose, this is the `app` service and runs
			// on the host `app`.
			...(process.env.SJS_HOSTNAME ? [process.env.SJS_HOSTNAME] : [])
		],
		hmr: process.env.SJS_HOSTNAME
			? { host: process.env.SJS_HOSTNAME, protocol: 'wss', clientPort: 443 }
			: undefined,
		// The live view of a device's browser is a websocket on the worker. In
		// front of a server the reverse proxy sends it there; on localhost there
		// is none, and the view waited for an answer until it timed out. Only
		// this path: the worker checks the one-time token it carries.
		proxy: process.env.SJS_TUNNEL_HOST
			? {
					'^/tunnel/vnc/\\d+(\\?|$)': {
						target: `ws://${process.env.SJS_TUNNEL_HOST}:${process.env.SJS_TUNNEL_PORT || '9333'}`,
						ws: true,
						rewrite: (path: string) => path.replace(/^\/tunnel/, '')
					}
				}
			: undefined
		// No `fs.allow` for `uploads/`.
		//
		// It was here so the dev server could hand back `/uploads/...` straight
		// from disk, which worked and quietly made dev the only environment where
		// the `/uploads/[...path]` route never runs: Vite's static middleware
		// answered first. That route is what refuses `uploads/files/`, the private
		// blob store behind the `files` table — so on dev, and only on dev, every
		// CV, export and project image was readable by anyone who knew its
		// filename, and no test on dev could have shown it.
		//
		// The route reads the files itself with `node:fs`, which `fs.allow` has no
		// say over, so serving still works here. It just goes the same way it goes
		// everywhere else.
	}
});
