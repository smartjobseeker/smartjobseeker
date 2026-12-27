/**
 * Sharing one of the user's devices: who it is shared with, who it can be shared with,
 * and an invite link for anyone else. Open while `keyId` is set.
 */

import { refreshAll } from '$app/navigation';

export interface ContactUser {
	id: string;
	name: string | null;
	email: string;
}
export interface DeviceShare {
	id: number;
	date_created: Date | null;
	user: ContactUser & { image: string | null };
}

export function deviceSharing(onError: (message: string) => void) {
	let sharingKeyId = $state<number | null>(null);
	let sharingContacts = $state<ContactUser[]>([]);
	let sharingExisting = $state<DeviceShare[]>([]);
	let sharingLoading = $state(false);

	// Invite-by-link: bring in someone who isn't a contact (or a user) yet.
	let inviteLink = $state<string | null>(null);
	let inviteLoading = $state(false);

	async function createInviteLink() {
		if (!sharingKeyId) return;
		inviteLoading = true;
		try {
			const res = await fetch('/api/device-shares/invite', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ apiKeyId: sharingKeyId })
			});
			const body = await res.json();
			if (res.ok) {
				inviteLink = body.url;
				await refreshAll(); // My Devices lists the invites that are open.
			} else {
				onError(body.error || 'Failed to create invite link');
			}
		} catch {
			onError('Failed to create invite link');
		} finally {
			inviteLoading = false;
		}
	}

	async function openShareModal(apiKeyId: number) {
		sharingKeyId = apiKeyId;
		inviteLink = null;
		sharingLoading = true;

		try {
			const [contactsRes, sharesRes] = await Promise.all([
				fetch('/api/contacts'),
				fetch(`/api/device-shares?apiKeyId=${apiKeyId}`)
			]);
			const contactsData = await contactsRes.json();
			const sharesData = await sharesRes.json();

			// Only show accepted contacts
			sharingContacts = (contactsData.contacts || [])
				.filter((c: { status: string }) => c.status === 'accepted')
				.map((c: { user: ContactUser }) => c.user);
			sharingExisting = sharesData.shares || [];
		} catch {
			onError('Failed to load sharing data');
			sharingKeyId = null;
		} finally {
			sharingLoading = false;
		}
	}

	function isSharedWith(userId: string): boolean {
		return sharingExisting.some((s) => s.user.id === userId);
	}

	async function shareWithContact(userId: string) {
		if (!sharingKeyId) return;

		try {
			const res = await fetch('/api/device-shares', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ apiKeyId: sharingKeyId, userId })
			});

			if (res.ok) {
				await openShareModal(sharingKeyId);
			} else {
				const data = await res.json();
				onError(data.error || 'Failed to share device');
			}
		} catch {
			onError('Failed to share device');
		}
	}

	async function unshareFromContact(userId: string) {
		if (!sharingKeyId) return;

		try {
			const res = await fetch('/api/device-shares', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ apiKeyId: sharingKeyId, userId })
			});

			if (res.ok) {
				await openShareModal(sharingKeyId);
			}
		} catch {
			onError('Failed to unshare device');
		}
	}

	return {
		get keyId() {
			return sharingKeyId;
		},
		get contacts() {
			return sharingContacts;
		},
		get existing() {
			return sharingExisting;
		},
		get loading() {
			return sharingLoading;
		},
		get inviteLink() {
			return inviteLink;
		},
		get inviteLoading() {
			return inviteLoading;
		},
		open: openShareModal,
		close: () => (sharingKeyId = null),
		isSharedWith,
		shareWithContact,
		unshareFromContact,
		createInviteLink
	};
}

export type DeviceSharing = ReturnType<typeof deviceSharing>;
