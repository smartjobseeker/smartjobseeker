<script lang="ts">
	// What the user can do while a run waits for them: continue, skip, open a login
	// link, or type into the browser.
	import type { BrowserInput } from './browser-input.svelte';
	import type { InterventionProps } from './intervention';
	import Spinner from '#lib/components/Spinner.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy, faEnvelope, faForward } from '@fortawesome/free-solid-svg-icons';

	let {
		input,
		isMagicLink,
		isVerification,
		verificationEmailAddress,
		copiedVerifyEmail,
		copyVerificationEmail,
		isSendingFeedback,
		feedbackSent,
		sendFeedback
	}: InterventionProps & { input: BrowserInput } = $props();
</script>

<div
	class="max-h-[45vh] shrink-0 space-y-2 overflow-y-auto border-t border-[var(--dash-border)] bg-[var(--dash-card)] p-3"
>
	<!-- Intervention message + action buttons -->
	<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
		<div class="text-sm text-[var(--dash-text-secondary)]">
			{#if isMagicLink}
				<p>Paste the login link from your email below and click Navigate, then click Continue.</p>
			{:else}
				<p>
					Complete the required action (login, CAPTCHA, or verification) in the browser above, then
					click Continue.
				</p>
			{/if}
			{#if isVerification && verificationEmailAddress}
				<p class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
					<FontAwesomeIcon icon={faEnvelope} class="h-3 w-3 text-[var(--dash-primary)]" />
					<span>Auto-verify: forward the email to</span>
					<code class="font-mono text-[var(--dash-primary)] select-all">
						{verificationEmailAddress}
					</code>
					<button
						onclick={copyVerificationEmail}
						class="transition-colors {copiedVerifyEmail
							? 'text-green-600'
							: 'text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]'}"
						title="Copy"
					>
						<FontAwesomeIcon icon={copiedVerifyEmail ? faCheck : faCopy} class="h-2.5 w-2.5" />
					</button>
					{#if copiedVerifyEmail}
						<span class="text-green-600">Copied!</span>
					{/if}
				</p>
			{/if}
		</div>
		<div class="flex shrink-0 items-center gap-2">
			<button
				onclick={() => sendFeedback('continue')}
				disabled={isSendingFeedback || feedbackSent}
				class="flex items-center gap-2 rounded-lg bg-[var(--dash-success)] px-4 py-2 text-sm text-white transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
			>
				{#if isSendingFeedback || feedbackSent}
					<Spinner size="w-3 h-3" />
				{:else}
					<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
				{/if}
				<span>{feedbackSent ? 'Resuming...' : 'Continue'}</span>
			</button>
			<button
				onclick={() => sendFeedback('skip')}
				disabled={isSendingFeedback || feedbackSent}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-border)] disabled:cursor-not-allowed disabled:opacity-50"
				title="Skip current action"
			>
				<FontAwesomeIcon icon={faForward} class="h-3 w-3" />
				<span>Skip</span>
			</button>
		</div>
	</div>
	<!-- Navigate URL (for magic link login) -->
	<div class="flex items-center gap-2 border-t border-[var(--dash-border)] pt-2">
		<input
			type="url"
			bind:value={input.navigateUrlValue}
			placeholder="Paste login URL from email"
			disabled={input.isNavigating}
			onkeydown={(e) => {
				if (e.key === 'Enter') input.sendNavigateUrl();
			}}
			class="flex-1 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1.5 text-sm text-[var(--dash-text)] focus:ring-1 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50 {isMagicLink
				? 'ring-1 ring-[var(--dash-warning)]'
				: ''}"
		/>
		<button
			onclick={() => input.sendNavigateUrl()}
			disabled={input.isNavigating || !input.navigateUrlValue.trim()}
			class="px-3 py-1.5 text-sm {isMagicLink
				? 'bg-[var(--dash-primary)] text-white'
				: 'border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text)]'} rounded-lg transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
			title="Open this URL in the browser the import uses"
		>
			{#if input.isNavigating}
				<Spinner size="w-3 h-3" />
			{:else}
				Navigate
			{/if}
		</button>
		{#if input.navigateUrlMessage}
			<span class="text-xs text-[var(--dash-text-muted)]">{input.navigateUrlMessage}</span>
		{/if}
	</div>
	<!-- Type text into browser (2FA codes, or any focused field — username, password, etc.) -->
	<div class="flex flex-col gap-2 border-t border-[var(--dash-border)] pt-2">
		<p class="text-xs text-[var(--dash-text-muted)]">
			Auto-focuses the relevant field (verification code, then any empty input) before typing. If it
			picks the wrong field and interactive mode is on, click the field in the browser view first.
		</p>
		<div class="flex items-center gap-2">
			<input
				type="text"
				bind:value={input.typeTextValue}
				placeholder="Text to send (2FA code, username, password, …)"
				disabled={input.isTypingText}
				onkeydown={(e) => {
					if (e.key === 'Enter') input.sendTypeText(true);
				}}
				class="flex-1 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1.5 text-sm text-[var(--dash-text)] focus:ring-1 focus:ring-[var(--dash-primary)] focus:outline-none disabled:opacity-50"
			/>
			<button
				onclick={() => input.sendTypeText(true)}
				disabled={input.isTypingText || !input.typeTextValue.trim()}
				class="rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-sm whitespace-nowrap text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
				title="Type text and submit the form"
			>
				{#if input.typeTextAction === 'send'}
					<Spinner size="w-3 h-3" />
				{:else}
					Send
				{/if}
			</button>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<button
				onclick={() => input.sendTypeText(false)}
				disabled={input.isTypingText || !input.typeTextValue.trim()}
				class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-border)] disabled:cursor-not-allowed disabled:opacity-50"
				title="Type text without submitting"
			>
				{#if input.typeTextAction === 'type'}
					<Spinner size="w-3 h-3" />
				{:else}
					Type only
				{/if}
			</button>
			<button
				onclick={() => input.submitBrowserForm()}
				disabled={input.isTypingText}
				class="rounded-lg bg-[var(--dash-success)] px-3 py-1.5 text-sm text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
				title="Click the submit button in the browser"
			>
				{#if input.typeTextAction === 'submit'}
					<Spinner size="w-3 h-3" />
				{:else}
					Submit
				{/if}
			</button>
			<button
				onclick={() => input.clearBrowserInput()}
				disabled={input.isTypingText}
				class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-border)] disabled:cursor-not-allowed disabled:opacity-50"
				title="Clear the input field in the browser"
			>
				{#if input.typeTextAction === 'clear'}
					<Spinner size="w-3 h-3" />
				{:else}
					Clear
				{/if}
			</button>
			{#if input.typeTextMessage}
				<span class="text-xs text-[var(--dash-text-muted)]">{input.typeTextMessage}</span>
			{/if}
		</div>
	</div>
</div>
