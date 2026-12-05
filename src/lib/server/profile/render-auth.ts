/**
 * How the headless browser that prints documents signs its requests.
 *
 * The profile pages it opens are public but version-aware, and the internal
 * render headers are how it asks for the owner's view of one
 * (`auth/internal-render.ts`). They go on requests to the app's own address
 * only. A page can load from other hosts, a picture a profile links for one,
 * and those requests leave as the browser made them.
 */

import type { Page } from 'patchright';
import { config } from '#lib/server/config.ts';
import { renderHeadersFor } from '#lib/server/auth/internal-render.ts';

/** Have `page` act as `userId` towards the app at `appOrigin`, and towards nothing else. */
export async function authenticateRenderPage(
	page: Page,
	appOrigin: string,
	userId: string
): Promise<void> {
	await page.route('**/*', async (route) => {
		const request = route.request();
		const extra = renderHeadersFor(request.url(), appOrigin, config.internalRenderSecret, userId);
		if (!extra) return route.continue();
		return route.continue({ headers: { ...request.headers(), ...extra } });
	});
}
