<script lang="ts">
	// One device key: whether its device is connected, and what can be done with it.
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faEllipsisVertical,
		faEye,
		faEyeSlash,
		faPencil,
		faShareAlt,
		faTrash,
		faUndo
	} from '@fortawesome/free-solid-svg-icons';
	import CopyButton from '../../../components/CopyButton.svelte';
	import {
		formatDate,
		formatRelativeTime,
		ownerOnlyNote,
		staleImage,
		type DeviceStatus
	} from './device-format';
	import type { DeviceKeys } from './device-keys.svelte';

	let {
		key,
		deviceStatus,
		isDuplicate,
		isStale,
		keys,
		menuOpenKeyId = $bindable(),
		visibleKeyId = $bindable(),
		openShareModal
	}: {
		key: PageData['apiKeys'][number];
		deviceStatus: DeviceStatus | undefined;
		isDuplicate: (key: PageData['apiKeys'][number]) => boolean;
		isStale: (key: PageData['apiKeys'][number]) => boolean;
		keys: DeviceKeys;
		/** The one key whose menu is open, and the one shown in full: one at a time. */
		menuOpenKeyId: number | null;
		visibleKeyId: number | null;
		openShareModal: (keyId: number) => void;
	} = $props();

	let menuDropUp = $state(false);

	function toggleMenu(keyId: number, event: MouseEvent) {
		if (menuOpenKeyId === keyId) {
			menuOpenKeyId = null;
			return;
		}
		const button = event.currentTarget as HTMLElement;
		const rect = button.getBoundingClientRect();
		menuDropUp = rect.bottom + 200 > window.innerHeight;
		menuOpenKeyId = keyId;
	}
</script>

<div class="p-4">
	<!-- Name row -->
	<div class="flex items-center gap-3">
		<div
			class={`h-2 w-2 flex-shrink-0 rounded-full ${
				key.revoked
					? 'bg-[var(--dash-text-muted)]'
					: deviceStatus
						? 'bg-[var(--dash-success)]'
						: 'bg-[var(--dash-text-muted)]'
			}`}
		></div>
		<div class="min-w-0 flex-1">
			{#if keys.editingKeyId === key.id}
				<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
					<input
						type="text"
						bind:value={keys.editKeyName}
						class="min-w-0 flex-1 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-sm text-[var(--dash-text)] focus:border-[var(--dash-primary)] focus:outline-none"
						onkeydown={(e) => {
							if (e.key === 'Enter') keys.renameApiKey(key.id);
							if (e.key === 'Escape') keys.editingKeyId = null;
						}}
					/>
					<div class="flex shrink-0 items-center gap-2">
						<button
							type="button"
							onclick={() => keys.renameApiKey(key.id)}
							class="rounded bg-[var(--dash-primary)] px-2 py-1 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
						>
							Save
						</button>
						<button
							type="button"
							onclick={() => {
								keys.editingKeyId = null;
							}}
							class="px-2 py-1 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
						>
							Cancel
						</button>
					</div>
				</div>
			{:else}
				<div class="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
					<p class="truncate font-medium text-[var(--dash-text)]">
						{key.name}
					</p>
					{#if key.awaits_confirmation}
						<span
							class="w-fit rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400"
						>
							Waiting for you
						</span>
					{:else if key.revoked}
						<span
							class="w-fit rounded-full bg-[var(--dash-bg)] px-2 py-0.5 text-xs text-[var(--dash-text-muted)]"
						>
							Revoked
						</span>
					{:else if deviceStatus}
						<span
							class="w-fit rounded-full bg-[var(--dash-success-light)] px-2 py-0.5 text-xs text-[var(--dash-success)]"
						>
							Connected
						</span>
					{:else if isDuplicate(key) && isStale(key)}
						<span
							class="w-fit rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400"
							title="Another key has the same name and this one hasn't connected — likely a leftover from the per-profile setup. Safe to delete."
						>
							Duplicate · unused
						</span>
					{:else if isDuplicate(key)}
						<span
							class="w-fit rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-600 dark:text-amber-400"
							title="Another key has the same name — leftover from the per-profile setup, or a deliberate second device."
						>
							Duplicate
						</span>
					{:else if isStale(key)}
						<span
							class="w-fit rounded-full bg-[var(--dash-bg)] px-2 py-0.5 text-xs text-[var(--dash-text-muted)]"
							title="No tunnel client has connected with this key recently."
						>
							Unused
						</span>
					{/if}
				</div>
				<p class="text-xs text-[var(--dash-text-muted)]">
					{#if deviceStatus}
						v{deviceStatus.clientVersion}
						{#if staleImage(deviceStatus)}
							&middot; <span
								title="The container image is older than the app code. Pull a new image to update Chrome, Node and the base OS."
							>
								image v{staleImage(deviceStatus)}
							</span>
						{/if}
						&middot; connected {formatRelativeTime(deviceStatus.connectedAt)}
					{:else}
						Created {formatDate(key.date_created)}
						{#if key.last_used}
							&middot; Last used {formatDate(key.last_used)}
						{/if}
					{/if}
				</p>
				{#if deviceStatus && ownerOnlyNote(deviceStatus)}
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						{ownerOnlyNote(deviceStatus)}
					</p>
				{/if}
			{/if}
		</div>

		<!-- Actions: inline on sm+, minimal on mobile -->
		<div class="flex items-center gap-1">
			{#if key.key_plain && !key.revoked}
				<button
					type="button"
					onclick={() => {
						visibleKeyId = visibleKeyId === key.id ? null : key.id;
					}}
					class="p-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
					title={visibleKeyId === key.id ? 'Hide key' : 'Show key'}
				>
					<FontAwesomeIcon icon={visibleKeyId === key.id ? faEyeSlash : faEye} class="h-4 w-4" />
				</button>
				<span class="p-2">
					<CopyButton text={key.key_plain} />
				</span>
			{/if}

			<!-- Overflow menu -->
			<div class="relative">
				<button
					type="button"
					onclick={(e) => toggleMenu(key.id, e)}
					class="p-2 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
					title="More actions"
				>
					<FontAwesomeIcon icon={faEllipsisVertical} class="h-4 w-4" />
				</button>
				{#if menuOpenKeyId === key.id}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div
						class="fixed inset-0 z-10"
						onclick={() => {
							menuOpenKeyId = null;
						}}
						onkeydown={(e) => e.key === 'Escape' && (menuOpenKeyId = null)}
					></div>
					<div
						class={`absolute right-0 z-20 min-w-[170px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg ${
							menuDropUp ? 'bottom-full mb-1' : 'top-full mt-1'
						}`}
					>
						<button
							type="button"
							onclick={() => {
								keys.editingKeyId = key.id;
								keys.editKeyName = key.name;
								menuOpenKeyId = null;
							}}
							class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
						>
							<FontAwesomeIcon icon={faPencil} class="h-3.5 w-3.5" />
							Rename
						</button>
						{#if key.revoked}
							{#if !key.awaits_confirmation}
								<button
									type="button"
									onclick={() => {
										keys.activateApiKey(key.id);
										menuOpenKeyId = null;
									}}
									class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-success)] transition-colors hover:bg-[var(--dash-bg)]"
								>
									<FontAwesomeIcon icon={faUndo} class="h-3.5 w-3.5" />
									Re-activate
								</button>
							{/if}
							<button
								type="button"
								onclick={() => {
									menuOpenKeyId = null;
									keys.deleteApiKey(key.id);
								}}
								class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-bg)]"
							>
								<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
								Delete
							</button>
						{:else}
							<button
								type="button"
								onclick={() => {
									menuOpenKeyId = null;
									openShareModal(key.id);
								}}
								class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
							>
								<FontAwesomeIcon icon={faShareAlt} class="h-3.5 w-3.5" />
								Share
							</button>
							<button
								type="button"
								onclick={() => {
									menuOpenKeyId = null;
									keys.revokeApiKey(key.id);
								}}
								class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-bg)]"
							>
								<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
								Revoke
							</button>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</div>

	{#if key.awaits_confirmation}
		<div class="mt-3 ml-5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
			<p class="text-[var(--dash-text)]">
				A connected app set up this device. Confirm it only if you asked for it: it gets your
				searches, and job sites are signed in to as you on it.
			</p>
			<div class="mt-2 flex items-center gap-2">
				<button
					type="button"
					onclick={() => keys.activateApiKey(key.id)}
					class="rounded-md bg-[var(--dash-primary)] px-3 py-1.5 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					Confirm this device
				</button>
				<button
					type="button"
					onclick={() => keys.deleteApiKey(key.id)}
					class="px-3 py-1.5 text-[var(--dash-error)] transition-colors hover:underline"
				>
					Not mine, delete it
				</button>
			</div>
		</div>
	{/if}

	{#if visibleKeyId === key.id && key.key_plain}
		<div class="mt-2 ml-5">
			<code
				class="rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 font-mono text-xs text-[var(--dash-text-secondary)] select-all"
			>
				{key.key_plain}
			</code>
		</div>
	{/if}
</div>
