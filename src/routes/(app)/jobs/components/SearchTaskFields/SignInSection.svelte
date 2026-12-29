<script lang="ts">
	// Whether the task's browser is signed in to its site, and signing in there.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy, faRightToBracket } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import { signInHelp, signsInFirst } from '#lib/import-tasks/sign-in.ts';
	import SignInPageField from '../SignInPageField.svelte';
	import type { SearchTaskFieldsProps, SearchTaskFieldsRow } from './types';

	let {
		searchTask,
		signInState,
		canEditSignInPage,
		onSignIn,
		signingIn,
		belowSignIn,
		desktopApp,
		deviceMissing,
		verificationEmailAddress
	}: Required<
		Pick<
			SearchTaskFieldsProps,
			| 'signInState'
			| 'canEditSignInPage'
			| 'onSignIn'
			| 'signingIn'
			| 'desktopApp'
			| 'verificationEmailAddress'
		>
	> &
		Pick<SearchTaskFieldsProps, 'belowSignIn'> & {
			searchTask: SearchTaskFieldsRow;
			deviceMissing: boolean;
		} = $props();

	const site = $derived(searchTask.job_platform);

	let copied = $state(false);
	function copyAddress() {
		if (!verificationEmailAddress) return;
		navigator.clipboard.writeText(verificationEmailAddress);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<p class="text-sm text-[var(--dash-text-secondary)]">
	{signInHelp(signsInFirst(site), site?.name)}
</p>

{#if onSignIn}
	<button
		type="button"
		onclick={onSignIn}
		disabled={signingIn}
		class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
	>
		{#if signingIn}
			<Spinner size="w-3.5 h-3.5" />
			Opening...
		{:else}
			<FontAwesomeIcon icon={faRightToBracket} class="h-3.5 w-3.5" />
			{signInState === 'signed_in' ? 'Sign in again' : 'Sign in'}
		{/if}
	</button>
	{@render belowSignIn?.()}
{:else if deviceMissing}
	<p class="text-sm text-[var(--dash-text-muted)]">Connect a device to sign in.</p>
{:else if desktopApp}
	<p class="text-sm text-[var(--dash-text-muted)]">
		Click "Open Browser" in the desktop app to sign in.
	</p>
{/if}

{#if verificationEmailAddress}
	<div class="border-t border-[var(--dash-border)] pt-3">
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

<!-- Only for somebody who may change it: their own site, or staff. -->
{#if canEditSignInPage && searchTask.platform_id && site}
	<div class="border-t border-[var(--dash-border)] pt-3">
		<SignInPageField
			platformId={searchTask.platform_id}
			platformName={site.name}
			value={site.login_page_url ?? null}
			onSaved={(url) => {
				// As the server has it: adding the page says a run signs in first.
				if (!!url !== !!site.login_page_url) site.sign_in_first = !!url;
				site.login_page_url = url;
			}}
		/>
	</div>
{/if}
