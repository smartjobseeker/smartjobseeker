<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faAt, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import LoginModeChooser from './LoginModeChooser.svelte';
	import { toLoginMode } from '#lib/import-tasks/sign-in.ts';

	/**
	 * An account on the platform: the email address or username the user signs
	 * in with, and nothing else. The server holds no platform passwords
	 * (since 2026-11-14); the user signs in in the browser, and the address is
	 * only typed by a run on a site that signs in with an emailed code.
	 */
	interface CredentialEntry {
		id: number;
		username: string | null;
		/**
		 * True when the account is another user's. Only a demo link makes one:
		 * its visitor runs on the link creator's device, signed in as the creator
		 * (server demo/provision.ts). Nobody can share an account with a contact.
		 */
		shared?: boolean;
		owner_user_id?: string | null;
		owner_label?: string | null;
	}
	interface Props {
		credentials: CredentialEntry[];
		selectedId: string;
		loginMode: string;
		platformId: number;
		profileId: number;
		platformName?: string | null;
		disabled?: boolean;
		/** When true, the login-mode toggle is hidden and the account list is
		 *  always rendered (caller is responsible for pinning loginMode to
		 *  "manual"). Used by flows where login is mandatory — e.g. admin
		 *  discovery, which can't proceed without logging in. */
		hideLoginMode?: boolean;
		/**
		 * Whether the platform has a `login_page_url`. Without one the scraper
		 * skips the login phase whatever mode is picked, so the chooser says so
		 * rather than letting the setting look effective. Defaults true because
		 * the admin caller only reaches this component on gated platforms.
		 */
		hasSignInPage?: boolean;
		onselect?: (credentialId: string) => void;
		onloginmodechange?: (mode: string) => void;
		oncredentialadded?: (cred: { id: number; username: string | null }) => void;
		oncredentialdeleted?: (credId: number) => void;
	}

	let {
		credentials = $bindable(),
		selectedId = $bindable(),
		loginMode = $bindable(),
		platformId,
		profileId,
		platformName = null,
		disabled = false,
		hideLoginMode = false,
		hasSignInPage = true,
		onselect,
		onloginmodechange,
		oncredentialadded,
		oncredentialdeleted
	}: Props = $props();

	// Saved credential ID to show "Current" badge
	let savedId = $state(selectedId);

	let isSaving = $state(false);
	let showAddForm = $state(false);
	let newUsername = $state('');
	let isDeletingId = $state<number | null>(null);

	function select(id: string) {
		if (disabled) return;
		showAddForm = false;
		selectedId = id;
		onselect?.(id);
	}

	function setLoginMode(mode: string) {
		if (disabled) return;
		loginMode = mode;
		onloginmodechange?.(mode);
	}

	async function addCredential() {
		if (!newUsername.trim()) return;
		isSaving = true;
		try {
			const response = await fetch(`/api/platforms/${platformId}/credentials`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					profileId,
					username: newUsername.trim()
				})
			});
			if (response.ok) {
				const { id: newId } = await response.json();
				const listRes = await fetch(
					`/api/platforms/${platformId}/credentials?profileId=${profileId}`
				);
				if (listRes.ok) {
					const data = await listRes.json();
					if (Array.isArray(data)) {
						credentials = data;
						const newCred = data.find((c: { id: number }) => c.id === newId);
						if (newCred) {
							selectedId = String(newCred.id);
							onselect?.(selectedId);
							oncredentialadded?.(newCred);
						}
					}
				}
			}
		} catch (err) {
			console.error('Failed to add credential:', err);
		} finally {
			isSaving = false;
			showAddForm = false;
			newUsername = '';
		}
	}

	async function deleteCredential(credId: number) {
		if (!confirm('Remove this account? Any import tasks using it will be unlinked.')) return;
		isDeletingId = credId;
		try {
			const response = await fetch(
				`/api/platforms/${platformId}/credentials?profileId=${profileId}&credentialId=${credId}`,
				{ method: 'DELETE' }
			);
			if (response.ok) {
				credentials = credentials.filter((c) => c.id !== credId);
				if (savedId === String(credId)) {
					savedId = 'none';
				}
				if (selectedId === String(credId)) {
					selectedId = savedId;
					onselect?.(selectedId);
				}
				oncredentialdeleted?.(credId);
			}
		} catch (err) {
			console.error('Failed to delete credential:', err);
		} finally {
			isDeletingId = null;
		}
	}
</script>

<div>
	{#if !hideLoginMode}
		<div class="mb-3">
			<h3 class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">
				How this task signs in
			</h3>
			<LoginModeChooser
				mode={toLoginMode(loginMode)}
				{platformName}
				{hasSignInPage}
				{disabled}
				onchange={setLoginMode}
			/>
		</div>
	{/if}

	<!-- The user's accounts on this site. Optional: a run signed in through
	     Browser View needs none. The one thing an address buys is a site that
	     signs in with an emailed code, which the run can then sign in to
	     without the user (the verification relay supplies the code). -->
	{#if loginMode !== 'none'}
		<div class="mt-3 mb-2 flex items-center justify-between">
			<div class="flex items-center gap-2">
				<FontAwesomeIcon icon={faAt} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
				<h2 class="text-sm font-medium text-[var(--dash-text)]">
					Your account on {platformName || 'this site'}
				</h2>
			</div>
			<div class="flex items-center gap-2">
				{#if isSaving}
					<Spinner size="w-3 h-3" color="var(--dash-text-muted)" />
				{/if}
				{#if !disabled}
					<button
						type="button"
						onclick={() => (showAddForm = !showAddForm)}
						class="flex items-center gap-1 rounded px-2 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-bg)]"
					>
						<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
						Add
					</button>
				{/if}
			</div>
		</div>
		<p class="mb-2 text-xs text-[var(--dash-text-muted)]">
			Optional. The email address you sign in with. On a site that signs you in with an emailed
			code, the run types it and reads the code from your verification relay, so it can sign in
			without you. No password is ever stored.
		</p>
		<div class="space-y-1.5">
			{#each credentials as cred, i (i)}
				<div
					class="
            rounded-md transition-colors {selectedId === String(cred.id)
						? 'border border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/10'
						: 'border border-transparent bg-[var(--dash-bg)] hover:border-[var(--dash-border)]'}
          "
				>
					<div class="flex items-center gap-2.5 px-3 py-2 text-sm">
						<button
							type="button"
							{disabled}
							onclick={() => select(String(cred.id))}
							class="flex flex-1 items-center gap-2.5 text-left text-[var(--dash-text)] disabled:opacity-60"
						>
							<span
								class="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2 {selectedId ===
								String(cred.id)
									? 'border-[var(--dash-primary)]'
									: 'border-[var(--dash-border)]'}"
							>
								{#if selectedId === String(cred.id)}
									<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
								{/if}
							</span>
							<span>{cred.username || 'No username'}</span>
							{#if savedId === String(cred.id)}
								<span class="text-xs font-medium text-[var(--dash-text-muted)]">Current</span>
							{/if}
							{#if cred.shared}
								<span
									class="rounded-full bg-[var(--dash-primary)]/10 px-1.5 py-0.5 text-xs text-[var(--dash-primary)]"
									title="Shared by {cred.owner_label ?? 'a contact'}"
								>
									shared by {cred.owner_label ?? 'a contact'}
								</span>
							{/if}
						</button>
						{#if !disabled && !cred.shared}
							<button
								type="button"
								onclick={() => deleteCredential(cred.id)}
								disabled={isDeletingId === cred.id}
								class="p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-error)]"
								title="Remove account"
							>
								{#if isDeletingId === cred.id}
									<Spinner size="w-3 h-3" />
								{:else}
									<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
								{/if}
							</button>
						{/if}
					</div>
				</div>
			{/each}
		</div>

		{#if credentials.length === 0 && !showAddForm}
			<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
				No account on file{platformName ? ` for ${platformName}` : ''}. Runs sign in through Browser
				View.
			</p>
		{/if}

		{#if !showAddForm && !disabled && loginMode !== 'none'}
			<button
				type="button"
				onclick={() => (showAddForm = true)}
				class="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--dash-border)] px-3 py-1.5 text-xs font-medium text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
				Add the email you sign in with
			</button>
		{/if}

		{#if showAddForm && !disabled}
			<div class="mt-3 space-y-3 rounded-lg bg-[var(--dash-bg)] p-3">
				<div>
					<label for="new-cred-username" class="mb-1 block text-sm text-[var(--dash-text)]">
						Email or username you sign in with
					</label>
					<input
						type="text"
						id="new-cred-username"
						bind:value={newUsername}
						placeholder="your@email.com"
						class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>
				<div class="flex justify-end gap-2">
					<button
						type="button"
						onclick={() => {
							showAddForm = false;
							newUsername = '';
						}}
						class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-card)]"
					>
						Cancel
					</button>
					<button
						type="button"
						onclick={addCredential}
						disabled={!newUsername.trim() || isSaving}
						class="flex items-center gap-1 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if isSaving}
							<Spinner size="w-3 h-3" />
						{:else}
							<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
						{/if}
						Add & Select
					</button>
				</div>
			</div>
		{/if}
	{/if}
</div>
