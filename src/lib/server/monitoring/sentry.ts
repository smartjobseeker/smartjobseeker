/**
 * Sentry/GlitchTip initialization for server-side (SvelteKit + Worker)
 *
 * Reads SENTRY_DSN from environment. If not set, Sentry is disabled.
 * Environment name is derived from SJS_APP_URL_HOST.
 */

import * as Sentry from '@sentry/sveltekit';
import {
	eventWithoutAddressSecrets,
	withoutConsoleLines
} from '#lib/monitoring/address-secrets.ts';
import { environmentForHost } from '#lib/monitoring/environment.ts';
import { isFrameworkClientError } from '#lib/monitoring/sentry-filters.ts';
import { withoutQuotedAnswer, withoutQuotedAnswers } from './quoted-answers';

/** Also names the environment in Langfuse, so both tools file a box alike. */
export function getEnvironmentName(): string {
	return environmentForHost(process.env.SJS_APP_URL_HOST || '');
}

/**
 * The processes that report, named as Sentry's `serverName` and in each trace's
 * metadata. `scraper` is a child process the worker runs a scrape in, which
 * traces but has never reported to Sentry.
 */
export type ProcessComponent = 'sveltekit' | 'worker' | 'scraper' | 'scraper-agent' | 'script';

let initialized = false;

export function initSentry(component: ProcessComponent) {
	const dsn = process.env.SENTRY_DSN;
	if (!dsn || initialized) return;

	Sentry.init({
		dsn,
		environment: getEnvironmentName(),
		serverName: component,
		tracesSampleRate: 0,
		// Sentry 11 registers module load hooks so libraries emit spans; nothing
		// here records spans, so they would only add a loader to every import.
		enableRuntimeChannelInjection: false,
		// Sentry 11 fills user.ip_address by default, which 10 never sent. Its
		// other new defaults stay: cookies and auth headers now arrive masked,
		// where 10 sent them raw. Not the request body, which it also attaches: that
		// is what somebody typed, a password or a letter. Nor a frame's variables,
		// which hold the same once `includeLocalVariables` is ever turned on.
		dataCollection: { userInfo: false, httpBodies: [], stackFrameVariables: false },
		beforeBreadcrumb: withoutConsoleLines,
		beforeSend(event) {
			const value = event.exception?.values?.[0]?.value;
			if (isFrameworkClientError(value)) return null;
			// An error can quote what a model wrote about somebody. Here rather
			// than where one is reported, since each way in passes this: a
			// request that threw, the error tracker, and the retries before it,
			// which Sentry keeps as breadcrumbs.
			for (const exception of event.exception?.values ?? []) {
				if (exception.value) exception.value = withoutQuotedAnswer(exception.value);
			}
			if (event.message) event.message = withoutQuotedAnswer(event.message);
			event.breadcrumbs = withoutQuotedAnswers(event.breadcrumbs);
			event.contexts = withoutQuotedAnswers(event.contexts);
			event.extra = withoutQuotedAnswers(event.extra);
			return eventWithoutAddressSecrets(event);
		}
	});

	initialized = true;
}

export { Sentry };
