<script lang="ts">
	// Whether the task's browser is signed in to its site, and signing in there. The
	// task's page asks for it by itself where an import needs it, so this is a line
	// for who wants to anyway: on a site that also works without, or as somebody else.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons';
	import { signInLine, signsInFirst } from '#lib/import-tasks/sign-in.ts';
	import type { SearchTaskFieldsProps, SearchTaskFieldsRow } from './types';

	let {
		searchTask,
		signInState,
		onSignIn,
		desktopApp,
		verificationEmailAddress
	}: Required<
		Pick<
			SearchTaskFieldsProps,
			'signInState' | 'onSignIn' | 'desktopApp' | 'verificationEmailAddress'
		>
	> & { searchTask: SearchTaskFieldsRow } = $props();

	const site = $derived(searchTask.job_platform);

	let copied = $state(false);
	function copyAddress() {
		if (!verificationEmailAddress) return;
		navigator.clipboard.writeText(verificationEmailAddress);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<!-- Without a browser to do it in there is nothing to say: that comes first, above. -->
{#if onSignIn || desktopApp}
	<p class="text-sm text-[var(--dash-text-secondary)]">
		{signInLine(signInState, signsInFirst(site), site?.name)}
		{#if onSignIn}
			<button
				type="button"
				onclick={onSignIn}
				class="ml-1 text-[var(--dash-primary)] hover:underline"
			>
				{signInState === 'signed_in' ? 'Sign in again' : 'Sign in'}
			</button>
		{:else if signInState !== 'signed_in'}
			Click "Open Browser" in the desktop app to do that.
		{/if}
	</p>
{/if}

{#if verificationEmailAddress}
	<div>
		<h3 class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">Emailed codes</h3>
		<p class="mb-2 text-sm text-[var(--dash-text-secondary)]">
			{site?.name ?? 'This site'} sometimes emails you a code when an import signs in. Forward those emails
			to this address and the import enters the code itself.
		</p>
		<div class="flex items-center gap-2">
			<code
				class="flex-1 truncate rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 font-mono text-xs text-[var(--dash-text)] select-all"
			>
				{verificationEmailAddress}
			</code>
			<button
				type="button"
				onclick={copyAddress}
				class="shrink-0 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-xs transition-colors hover:bg-[var(--dash-border)]"
				title="Copy to clipboard"
				aria-label="Copy the address"
			>
				<FontAwesomeIcon
					icon={copied ? faCheck : faCopy}
					class="h-3.5 w-3.5 {copied ? 'text-[var(--dash-success)]' : ''}"
				/>
			</button>
		</div>
	</div>
{/if}
