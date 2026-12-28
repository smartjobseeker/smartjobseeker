import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { listOpenDeviceInvites, listSharedWithMe } from '#lib/server/device-shares.ts';
import { getDesktopDownloads } from '#lib/server/desktop-release.ts';

export const load: PageServerLoad = async ({ parent, cookies }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}
	if (!layoutData.user) {
		redirect(302, '/login');
	}

	// Persist the setup-instructions collapse state in a cookie so SSR renders
	// the right state on refresh (no expand→collapse flash). Defaults to open.
	const setupExpanded = cookies.get('devices_setup_expanded') !== 'false';

	// listSharedWithMe no longer carries the device key at all — a contact uses
	// the device through the import flow rather than configuring a tunnel client
	// — so there is nothing left to strip here.
	const apiKeys = await listApiKeys(layoutData.user.id, {
		withKeys: !layoutData.adminUser
	});
	const sharedDevices = await listSharedWithMe(layoutData.user.id);

	return {
		apiKeys,
		sharedDevices,
		openInvites: await listOpenDeviceInvites(layoutData.user.id),
		setupExpanded,
		// Not awaited: SvelteKit streams it, so a slow GitHub never holds up
		// the page. The links fall back to the release page until it lands.
		desktopDownloads: getDesktopDownloads()
	};
};
