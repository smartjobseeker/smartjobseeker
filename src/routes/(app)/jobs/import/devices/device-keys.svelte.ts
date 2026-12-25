/**
 * The user's device keys: making, renaming, revoking and deleting them, and the key just
 * made, which the page shows until it is dismissed.
 */
import { refreshAll } from '$app/navigation';

export function deviceKeys(pollOwnedSjsBrowserStatus: () => Promise<void>) {
	let showAddForm = $state(false);
	let newKeyName = $state('');
	let isCreating = $state(false);
	let newlyCreatedKey = $state<string | null>(null);
	let newlyCreatedKeyId = $state<number | null>(null);
	let newlyCreatedKeyName = $state<string>('');

	function dismissNewKey() {
		newlyCreatedKey = null;
		newlyCreatedKeyId = null;
		newlyCreatedKeyName = '';
	}
	let errorMessage = $state<string | null>(null);

	let editingKeyId = $state<number | null>(null);
	let editKeyName = $state('');

	async function renameApiKey(keyId: number) {
		const name = editKeyName.trim();
		if (!name) return;

		try {
			const res = await fetch(`/api/api-keys/${keyId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'rename', name })
			});
			if (res.ok) {
				editingKeyId = null;
				await refreshAll();
			}
		} catch {
			errorMessage = 'Failed to rename device key';
		}
	}

	async function createApiKey() {
		if (!newKeyName.trim()) return;
		isCreating = true;
		errorMessage = null;

		try {
			const res = await fetch('/api/api-keys', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: newKeyName.trim()
				})
			});

			const result = await res.json();

			if (!res.ok) {
				errorMessage = result.error || result.message || 'Failed to create device key';
				return;
			}

			newlyCreatedKey = result.key;
			newlyCreatedKeyId = result.id;
			newlyCreatedKeyName = newKeyName.trim();
			newKeyName = '';
			showAddForm = false;
			// Surface the new device immediately so the wizard can watch it connect.
			await pollOwnedSjsBrowserStatus();
			await refreshAll();
		} catch {
			errorMessage = 'Failed to create device key';
		} finally {
			isCreating = false;
		}
	}

	async function revokeApiKey(keyId: number) {
		if (!confirm('Revoke this device key? The device will be disconnected.')) {
			return;
		}

		try {
			const res = await fetch(`/api/api-keys/${keyId}`, { method: 'DELETE' });
			if (res.ok) {
				await refreshAll();
			}
		} catch {
			errorMessage = 'Failed to revoke device key';
		}
	}

	async function activateApiKey(keyId: number) {
		try {
			const res = await fetch(`/api/api-keys/${keyId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'activate' })
			});
			if (res.ok) {
				await refreshAll();
			}
		} catch {
			errorMessage = 'Failed to activate device key';
		}
	}

	async function deleteApiKey(keyId: number) {
		if (!confirm('Delete this device key? This cannot be undone.')) return;

		try {
			const res = await fetch(`/api/api-keys/${keyId}?permanent=true`, { method: 'DELETE' });
			if (res.ok) {
				await refreshAll();
			}
		} catch {
			errorMessage = 'Failed to delete device key';
		}
	}

	return {
		get errorMessage() {
			return errorMessage;
		},
		set errorMessage(value) {
			errorMessage = value;
		},
		get showAddForm() {
			return showAddForm;
		},
		set showAddForm(value) {
			showAddForm = value;
		},
		get newKeyName() {
			return newKeyName;
		},
		set newKeyName(value) {
			newKeyName = value;
		},
		get editingKeyId() {
			return editingKeyId;
		},
		set editingKeyId(value) {
			editingKeyId = value;
		},
		get editKeyName() {
			return editKeyName;
		},
		set editKeyName(value) {
			editKeyName = value;
		},
		get isCreating() {
			return isCreating;
		},
		get newlyCreatedKey() {
			return newlyCreatedKey;
		},
		get newlyCreatedKeyId() {
			return newlyCreatedKeyId;
		},
		get newlyCreatedKeyName() {
			return newlyCreatedKeyName;
		},
		dismissNewKey,
		createApiKey,
		renameApiKey,
		revokeApiKey,
		activateApiKey,
		deleteApiKey
	};
}

export type DeviceKeys = ReturnType<typeof deviceKeys>;
