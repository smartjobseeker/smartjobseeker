<script lang="ts">
	// How the task signs in to its site, and signing in ahead of a run.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy, faEnvelope, faRightToBracket } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import { toLoginMode } from '#lib/import-tasks/sign-in.ts';
	import CredentialSelector from '../CredentialSelector.svelte';
	import SignInPageField from '../SignInPageField.svelte';
	import type { TaskSignIn } from './task-sign-in.svelte.ts';
	import type { SearchTaskFieldsProps } from './types';

	let {
		signIn,
		searchTask,
		platformId,
		profileId,
		canEditSignInPage,
		onSignInNow,
		signingInNow,
		verificationEmailAddress
	}: Required<
		Pick<
			SearchTaskFieldsProps,
			| 'searchTask'
			| 'profileId'
			| 'canEditSignInPage'
			| 'onSignInNow'
			| 'signingInNow'
			| 'verificationEmailAddress'
		>
	> & { signIn: TaskSignIn; platformId: number } = $props();

	const {
		copiedVerifyEmail,
		copyVerificationEmail,
		credentialDirty,
		isSavingCredential,
		signInPageUrl,
		hasSignInPage,
		editLoginMode,
		loginModeDirty,
		isSavingLoginMode,
		credentialSaveError,
		saveLoginAndCredential
	} = $derived(signIn);
</script>

{#snippet saveCancel(dirty: boolean, saving: boolean, onSave: () => void, onCancel: () => void)}
	{#if dirty}
		<div class="flex items-center gap-2">
			<button
				type="button"
				onclick={onSave}
				disabled={saving}
				class="flex items-center gap-1 rounded-md bg-[var(--dash-primary)] px-3 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
			>
				{#if saving}
					<Spinner size="w-3 h-3" />
				{:else}
					<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
				{/if}
				Save
			</button>
			<button
				type="button"
				onclick={onCancel}
				class="rounded-md border border-[var(--dash-border)] px-3 py-1 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				Cancel
			</button>
		</div>
	{/if}
{/snippet}

<!-- Login URL (add mode only). The edit page renders
               SignInPageField instead: the column is platform-level, but it
               is also the thing that decides whether a task ever signs in,
               so hiding it there left users with no way to fix a task that
               silently skipped the login. -->

<!-- Credentials -->
<!-- The platform's sign-in page, which decides whether any of
	     the settings below do anything at all. It used to be
	     absent from this page entirely, so a task whose platform
	     had no URL on file could be set to sign in and simply
	     never would. -->
{#if searchTask?.platform_id}
	<SignInPageField
		platformId={searchTask.platform_id}
		platformName={searchTask?.job_platform?.name}
		value={signInPageUrl}
		canEdit={canEditSignInPage}
		promptForUrl={toLoginMode(editLoginMode) !== 'none'}
		onSaved={(url) => {
			signIn.signInPageUrl = url;
			if (searchTask?.job_platform) {
				searchTask.job_platform.login_page_url = url;
			}
		}}
	/>
{/if}

<!-- A getter and setter for the list, because Svelte's dev check takes a plain
     bind to state behind a prop for a missing bind further up. -->
<CredentialSelector
	bind:credentials={
		() => signIn.editPlatformCredentials, (value) => (signIn.editPlatformCredentials = value)
	}
	bind:selectedId={signIn.editSelectedCredentialId}
	bind:loginMode={signIn.editLoginMode}
	{platformId}
	{profileId}
	{hasSignInPage}
	platformName={searchTask?.job_platform?.name}
	oncredentialadded={() => {
		// Auto-save credential selection when a new one is added via "Add & Select"
		signIn.saveCredential();
	}}
	oncredentialdeleted={(credId) => {
		if (searchTask?.platform_credential_id === credId) {
			searchTask.platform_credential_id = null;
			signIn.editSavedCredentialId = 'none';
		}
	}}
/>

{#if loginModeDirty || credentialDirty}
	<div class="mt-3">
		{@render saveCancel(
			true,
			isSavingLoginMode || isSavingCredential,
			saveLoginAndCredential,
			() => {
				signIn.editLoginMode = signIn.editSavedLoginMode;
				signIn.editSelectedCredentialId = signIn.editSavedCredentialId;
				signIn.credentialSaveError = null;
			}
		)}
	</div>
{/if}

{#if credentialSaveError}
	<p class="mt-2 text-xs text-[var(--dash-error)]" role="alert">
		{credentialSaveError}
	</p>
{/if}

<!-- Signing in by hand, without waiting for a run to ask.
	     The same Chrome scrapes and browses, so the session the
	     user creates here is the one the next run uses — which is
	     what makes signing in once enough, now that no password
	     is stored anywhere. -->
{#if toLoginMode(editLoginMode) === 'manual' && hasSignInPage}
	<div class="border-t border-[var(--dash-border)] pt-3">
		{#if onSignInNow}
			<button
				type="button"
				onclick={onSignInNow}
				disabled={signingInNow}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
			>
				{#if signingInNow}
					<Spinner size="w-3.5 h-3.5" />
					Opening...
				{:else}
					<FontAwesomeIcon icon={faRightToBracket} class="h-3.5 w-3.5" />
					Sign in now
				{/if}
			</button>
			<p class="mt-1.5 text-xs text-[var(--dash-text-muted)]">
				Opens the sign-in page in this task's browser so you can sign in before the next run,
				instead of the run stopping to ask.
			</p>
		{:else}
			<p class="text-xs text-[var(--dash-text-muted)]">
				Start a run and it will stop at the sign-in page, where Browser View lets you sign in.
				Connect a device to sign in ahead of time instead.
			</p>
		{/if}
	</div>
{/if}

<!-- Email Verification Relay -->
{#if verificationEmailAddress}
	<div class="border-t border-[var(--dash-border)] pt-3">
		<div class="mb-1.5 flex items-center gap-2">
			<FontAwesomeIcon icon={faEnvelope} class="h-3.5 w-3.5 text-[var(--dash-text-muted)]" />
			<span class="text-sm text-[var(--dash-text-secondary)]"> Email verification relay </span>
		</div>
		<div class="flex items-center gap-2">
			<code
				class="flex-1 truncate rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 font-mono text-xs text-[var(--dash-text)] select-all"
			>
				{verificationEmailAddress}
			</code>
			<button
				type="button"
				onclick={copyVerificationEmail}
				class="shrink-0 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-xs transition-colors hover:bg-[var(--dash-border)]"
				title="Copy to clipboard"
			>
				{#if copiedVerifyEmail}
					<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5 text-[var(--dash-success)]" />
				{:else}
					<FontAwesomeIcon icon={faCopy} class="h-3.5 w-3.5" />
				{/if}
			</button>
		</div>
		<p class="mt-1.5 text-xs text-[var(--dash-text-muted)]">
			Forward verification emails from job sites to this address for auto-login.
		</p>
	</div>
{/if}
