import type { PageServerLoad } from './$types';
import { getDesktopDownloads } from '#lib/server/desktop-release.ts';

/**
 * The public download page: the desktop app's installers, for someone who has
 * no account yet. The same lookup the Devices page uses, so both offer the
 * same version.
 *
 * Not awaited: the lookup asks GitHub (cached for an hour) and must not hold
 * the page. The buttons link to the release page until it lands.
 */
export const load: PageServerLoad = async () => {
	return { desktopDownloads: getDesktopDownloads() };
};
