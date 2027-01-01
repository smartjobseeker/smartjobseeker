<script lang="ts">
	// Invite links the user made that have given nobody access yet (SEC-043).
	import type { PageData } from './$types';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faLink } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import { formatDate } from './device-format';

	let { invites }: { invites: PageData['openInvites'] } = $props();

	let cancelling = $state<string | null>(null);
	let problem = $state<string | null>(null);

	async function cancel(id: string) {
		cancelling = id;
		problem = null;
		try {
			const res = await fetch('/api/device-shares/invite', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id })
			});
			if (!res.ok) problem = (await res.json()).error ?? 'Could not cancel the invite.';
			await refreshAll();
		} catch {
			problem = 'Could not cancel the invite.';
		} finally {
			cancelling = null;
		}
	}
</script>

{#if problem}
	<p class="text-sm text-[var(--dash-error)]" role="alert">{problem}</p>
{/if}

{#if invites.length > 0}
	<Card>
		<div class="flex items-center gap-2 border-b border-[var(--dash-border)] p-4">
			<FontAwesomeIcon icon={faLink} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
			<h2 class="font-medium text-[var(--dash-text)]">Open Invite Links</h2>
		</div>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each invites as invite (invite.id)}
				<div class="flex items-center gap-3 p-4">
					<div class="min-w-0 flex-1">
						<p class="truncate font-medium text-[var(--dash-text)]">{invite.deviceName}</p>
						<p class="text-xs text-[var(--dash-text-muted)]">
							{#if invite.createdAt}Made {formatDate(invite.createdAt)} &middot;
							{/if}{#if invite.used}Used, waiting for them to confirm their address &middot;
							{/if}Expires {formatDate(invite.expiresAt)}
						</p>
					</div>
					<button
						type="button"
						onclick={() => cancel(invite.id)}
						disabled={cancelling !== null}
						class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
					>
						Cancel invite
					</button>
				</div>
			{/each}
		</div>
		<div
			class="border-t border-[var(--dash-border)] px-4 py-3 text-xs text-[var(--dash-text-secondary)]"
		>
			The first person to open one of these can use the device. Cancel a link you no longer need.
		</div>
	</Card>
{/if}
