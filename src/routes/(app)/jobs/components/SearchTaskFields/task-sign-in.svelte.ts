/**
 * How an import task signs in to its site: the account, the login mode, the
 * sign-in page, and the address verification emails can be forwarded to.
 *
 * Call it while a component sets up, and call `resync` from its `onMount`.
 * `props` has to read the component's props anew each time, so pass getters.
 */
import { untrack } from 'svelte';
import type { TaskFields } from './task-fields.svelte.ts';
import type { SearchTaskFieldsProps, SearchTaskFieldsRow } from './types';

export type TaskSignIn = ReturnType<typeof taskSignIn>;

export function taskSignIn(
	props: {
		readonly searchTask: SearchTaskFieldsRow | null;
		readonly platformCredentials: NonNullable<SearchTaskFieldsProps['platformCredentials']>;
		readonly devices: NonNullable<SearchTaskFieldsProps['devices']>;
		readonly verificationEmailAddress: string | null;
	},
	fields: TaskFields
) {
	const { browserConfigField, patchSearchTask } = fields;
	/** The task as it stood at mount; see `taskFields`. */
	const task = untrack(() => props.searchTask);

	// ── Verification email relay ──
	let copiedVerifyEmail = $state(false);
	function copyVerificationEmail() {
		if (!props.verificationEmailAddress) return;
		navigator.clipboard.writeText(props.verificationEmailAddress);
		copiedVerifyEmail = true;
		setTimeout(() => (copiedVerifyEmail = false), 2000);
	}

	// Credentials (edit) — kept on manual save because picking a shared
	// credential can cascade a device change that we want to confirm
	// explicitly, and the combined PATCH surfaces a custom error.
	let editPlatformCredentials = $state(untrack(() => props.platformCredentials));
	const editInitialCredId = task?.platform_credential_id?.toString() ?? 'none';
	let editSavedCredentialId = $state<string>(editInitialCredId);
	let editSelectedCredentialId = $state<string>(editInitialCredId);
	const credentialDirty = $derived(editSelectedCredentialId !== editSavedCredentialId);
	let isSavingCredential = $state(false);

	// The platform's sign-in page. Mirrored into local state because
	// SignInPageField can add one while the page is open, and both the mode
	// chooser's copy and the "sign in now" target depend on it.
	let signInPageUrl = $state<string | null>(task?.job_platform?.login_page_url ?? null);
	const hasSignInPage = $derived(!!signInPageUrl);

	// Login mode (edit)
	let editLoginMode = $state<string>(task?.login_mode ?? 'manual');
	let editSavedLoginMode = $state<string>(task?.login_mode ?? 'manual');
	const loginModeDirty = $derived(editLoginMode !== editSavedLoginMode);
	let isSavingLoginMode = $state(false);

	let credentialSaveError = $state<string | null>(null);

	async function saveLoginAndCredential() {
		// Nothing to save against without a task: this whole path PATCHes
		// `searchTaskId`, and the writes at the end update the row it returned.
		if (!props.searchTask) return;
		isSavingCredential = true;
		isSavingLoginMode = true;
		credentialSaveError = null;
		try {
			const body: Record<string, unknown> = {};
			if (loginModeDirty) body.login_mode = editLoginMode;
			let cascadedDeviceId: number | null | undefined = undefined;
			if (credentialDirty) {
				const credId =
					editSelectedCredentialId === 'none' ? null : parseInt(editSelectedCredentialId);
				body.platform_credential_id = credId;

				// If picking a credential shared by another user, the task's device
				// must be one owned by that credential's owner. Auto-pick a
				// compatible shared device when the current one doesn't match.
				if (credId !== null) {
					const cred = editPlatformCredentials.find((c) => c.id === credId);
					const credOwner = cred?.shared ? cred.owner_user_id : null;
					if (credOwner) {
						const currentDevice = props.devices.find((d) => d.apiKeyId === fields.sjsBrowserApiKey);
						const matches = currentDevice?.owner_user_id === credOwner;
						if (!matches) {
							const compatible = props.devices.find((d) => d.owner_user_id === credOwner);
							if (!compatible) {
								throw new Error(
									`${
										cred?.owner_label ?? 'The owner'
									} hasn't shared a device with you for this credential — ask them to share one.`
								);
							}
							cascadedDeviceId = compatible.apiKeyId;
							body.sjsbrowser_api_key = compatible.apiKeyId;
						}
					}
				}
			}
			await patchSearchTask(body);
			if (loginModeDirty) {
				props.searchTask.login_mode = editLoginMode;
				editSavedLoginMode = editLoginMode;
			}
			if (credentialDirty) {
				props.searchTask.platform_credential_id = body.platform_credential_id as number | null;
				editSavedCredentialId = editSelectedCredentialId;
			}
			if (cascadedDeviceId !== undefined) {
				// The credential PATCH already wrote sjsbrowser_api_key, so just
				// re-seed the auto-save helper to match the new saved state — no
				// second PATCH, no stray Saved · Undo pill.
				fields.sjsBrowserApiKey = cascadedDeviceId;
				browserConfigField.reset({
					provider: browserConfigField.saved.provider,
					apiKey: cascadedDeviceId
				});
				props.searchTask.sjsbrowser_api_key = cascadedDeviceId;
			}
		} catch (err) {
			credentialSaveError = err instanceof Error ? err.message : 'Failed to save';
		} finally {
			isSavingCredential = false;
			isSavingLoginMode = false;
		}
	}

	// Wrappers kept for callers (oncredentialadded auto-save) that target only
	// one field — they reuse the combined save.
	async function saveCredential() {
		await saveLoginAndCredential();
	}

	function resync() {
		if (props.searchTask) {
			const credId = props.searchTask.platform_credential_id?.toString() ?? 'none';
			editSavedCredentialId = credId;
			editSelectedCredentialId = credId;
			editLoginMode = props.searchTask.login_mode ?? 'manual';
			editSavedLoginMode = props.searchTask.login_mode ?? 'manual';
			signInPageUrl = props.searchTask.job_platform?.login_page_url ?? null;
		}
	}

	return {
		get copiedVerifyEmail() {
			return copiedVerifyEmail;
		},
		get credentialDirty() {
			return credentialDirty;
		},
		get isSavingCredential() {
			return isSavingCredential;
		},
		get hasSignInPage() {
			return hasSignInPage;
		},
		get loginModeDirty() {
			return loginModeDirty;
		},
		get isSavingLoginMode() {
			return isSavingLoginMode;
		},
		get editPlatformCredentials() {
			return editPlatformCredentials;
		},
		set editPlatformCredentials(value: NonNullable<SearchTaskFieldsProps['platformCredentials']>) {
			editPlatformCredentials = value;
		},
		get editSavedCredentialId() {
			return editSavedCredentialId;
		},
		set editSavedCredentialId(value: string) {
			editSavedCredentialId = value;
		},
		get editSelectedCredentialId() {
			return editSelectedCredentialId;
		},
		set editSelectedCredentialId(value: string) {
			editSelectedCredentialId = value;
		},
		get signInPageUrl() {
			return signInPageUrl;
		},
		set signInPageUrl(value: string | null) {
			signInPageUrl = value;
		},
		get editLoginMode() {
			return editLoginMode;
		},
		set editLoginMode(value: string) {
			editLoginMode = value;
		},
		get editSavedLoginMode() {
			return editSavedLoginMode;
		},
		set editSavedLoginMode(value: string) {
			editSavedLoginMode = value;
		},
		get credentialSaveError() {
			return credentialSaveError;
		},
		set credentialSaveError(value: string | null) {
			credentialSaveError = value;
		},
		copyVerificationEmail,
		saveLoginAndCredential,
		saveCredential,
		resync
	};
}
