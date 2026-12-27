import * as Sentry from '@sentry/sveltekit';
import { PUBLIC_SENTRY_DSN } from '$app/env/public';
import {
	eventWithoutAddressSecrets,
	withoutConsoleLines
} from '#lib/monitoring/address-secrets.ts';
import { environmentForHost } from '#lib/monitoring/environment.ts';
import { isFrameworkClientError } from '#lib/monitoring/sentry-filters.ts';

/**
 * Read through `$app/env/public` (declared in src/env.ts), NOT `import.meta.env`.
 *
 * SvelteKit does not point Vite's `envPrefix` at `PUBLIC_`, so
 * `import.meta.env` carries only Vite's own keys — on this app it is exactly
 * `BASE_URL`, `DEV`, `MODE`, `PROD`, `SSR`, `VITE_USER_NODE_ENV`. Reading
 * `import.meta.env.PUBLIC_SENTRY_DSN` therefore yielded `undefined` no matter
 * how the variable was supplied, `Sentry.init` never ran, and `handleError`
 * was `undefined`. Every browser-side error since this file was written went
 * nowhere: 450 events in GlitchTip, all of them `platform: node`, not one
 * from a browser in any environment.
 *
 * It failed silently in the shape that hides longest — the container env had
 * the DSN, the SDK was installed, the CSP allowed the host, and the server
 * half of the same integration was reporting normally.
 *
 * A dynamic variable (the default in src/env.ts) reads the value SvelteKit
 * serializes into the page from the server's own environment, so one image
 * picks up whichever DSN its environment sets, and nothing has to be known at
 * build time.
 */
const dsn = PUBLIC_SENTRY_DSN;

if (dsn) {
	const environment = environmentForHost(window.location.hostname);

	Sentry.init({
		dsn,
		environment,
		tracesSampleRate: 0,
		// Sentry 11 has the server infer the sender's IP by default; 10 did not.
		dataCollection: { userInfo: false },
		beforeBreadcrumb: withoutConsoleLines,
		beforeSend(event) {
			const value = event.exception?.values?.[0]?.value;
			return isFrameworkClientError(value) ? null : eventWithoutAddressSecrets(event);
		}
	});
}

export const handleError = dsn ? Sentry.handleErrorWithSentry() : undefined;
