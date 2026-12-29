<script lang="ts">
	// Sharing a device: with contacts, or with anyone through an invite link.
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faLink, faTimes, faUserMinus } from '@fortawesome/free-solid-svg-icons';
	import CopyButton from '../../../components/CopyButton.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { initials } from '#lib/initials.ts';
	import { portalToBody } from '#lib/actions/portal.ts';
	import type { DeviceConnections } from './device-connections.svelte';
	import { ownerOnlyNote } from './device-format';
	import type { DeviceSharing } from './device-sharing.svelte';

	let {
		apiKeys,
		sharing,
		connections
	}: {
		apiKeys: PageData['apiKeys'];
		sharing: DeviceSharing;
		connections: DeviceConnections;
	} = $props();
</script>

<!-- Share Device Modal -->
{#if sharing.keyId !== null}
	{@const sharingKey = apiKeys.find((k) => k.id === sharing.keyId)}
	{@const status = connections.getDeviceStatus(sharing.keyId)}
	{@const notYet = status ? ownerOnlyNote(status) : null}
	<div
		use:portalToBody={{ onClose: () => sharing.close() }}
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
	>
		<div
			class="w-full max-w-md rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] shadow-xl"
		>
			<div class="flex items-center justify-between border-b border-[var(--dash-border)] p-4">
				<h3 class="font-medium text-[var(--dash-text)]">
					Share "{sharingKey?.name}"
				</h3>
				<button
					type="button"
					onclick={() => {
						sharing.close();
					}}
					class="p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
				>
					<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
				</button>
			</div>

			<div class="p-4">
				{#if notYet}
					<p class="mb-4 text-sm text-[var(--dash-warning)]">{notYet}</p>
				{/if}
				{#if sharing.loading}
					<div class="flex items-center justify-center py-8">
						<Spinner size="w-6 h-6" />
					</div>
				{:else}
					{#if sharing.contacts.length === 0 && sharing.existing.length === 0}
						<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
							No contacts yet — invite someone with a link below, or <a
								href={resolve('contacts')}
								class="text-[var(--dash-primary)] hover:underline"
							>
								add a contact
							</a> to share directly.
						</p>
					{:else}
						<!-- Currently shared with -->
						{#if sharing.existing.length > 0}
							<div class="mb-4">
								<p
									class="mb-2 text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
								>
									Shared with
								</p>
								<div class="space-y-2">
									{#each sharing.existing as share (share.id)}
										<div
											class="flex items-center justify-between rounded-lg border border-[var(--dash-primary)]/20 bg-[var(--dash-primary)]/5 px-3 py-2"
										>
											<div class="flex items-center gap-2">
												<div
													class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary)]/20 text-[10px] font-medium text-[var(--dash-primary)]"
												>
													{initials(share.user)}
												</div>
												<span class="text-sm text-[var(--dash-text)]">
													{share.user.name || share.user.email}
												</span>
											</div>
											<button
												type="button"
												onclick={() => sharing.unshareFromContact(share.user.id)}
												class="p-1 text-[var(--dash-text-muted)] transition-colors hover:text-red-400"
												title="Remove access"
											>
												<FontAwesomeIcon icon={faUserMinus} class="h-3.5 w-3.5" />
											</button>
										</div>
									{/each}
								</div>
							</div>
						{/if}

						<!-- Available contacts to share with -->
						{@const unsharedContacts = sharing.contacts.filter((c) => !sharing.isSharedWith(c.id))}
						{#if unsharedContacts.length > 0}
							<div>
								<p
									class="mb-2 text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
								>
									Your contacts
								</p>
								<div class="space-y-1">
									{#each unsharedContacts as contact (contact.id)}
										<button
											type="button"
											onclick={() => sharing.shareWithContact(contact.id)}
											class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition-colors hover:bg-[var(--dash-bg)]"
										>
											<div
												class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--dash-text-muted)]/20 text-[10px] font-medium text-[var(--dash-text-muted)]"
											>
												{initials(contact)}
											</div>
											<span class="text-sm text-[var(--dash-text)]">
												{contact.name || contact.email}
											</span>
										</button>
									{/each}
								</div>
							</div>
						{:else if sharing.existing.length > 0}
							<p class="py-2 text-center text-sm text-[var(--dash-text-secondary)]">
								Shared with all your contacts.
							</p>
						{/if}
					{/if}

					<!-- Invite by link -->
					<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
						<p
							class="mb-1 text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
						>
							Invite by link
						</p>
						<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
							Anyone with this link can use this device to import jobs, with no setup or install on
							their end. They create an account (or sign in) to accept.
						</p>
						{#if sharing.inviteLink}
							<div class="flex items-center gap-2">
								<code
									class="min-w-0 flex-1 truncate rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 font-mono text-xs text-[var(--dash-text-secondary)]"
								>
									{sharing.inviteLink}
								</code>
								<span class="shrink-0"><CopyButton text={sharing.inviteLink} /></span>
							</div>
							<p class="mt-1.5 text-xs text-[var(--dash-text-muted)]">
								Single-use · expires in 7 days
							</p>
						{:else}
							<button
								type="button"
								onclick={sharing.createInviteLink}
								disabled={sharing.inviteLoading}
								class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
							>
								{#if sharing.inviteLoading}
									<Spinner size="w-3.5 h-3.5" />
								{:else}
									<FontAwesomeIcon icon={faLink} class="h-3.5 w-3.5" />
								{/if}
								<span>Create invite link</span>
							</button>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
