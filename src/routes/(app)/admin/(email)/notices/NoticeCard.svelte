<script lang="ts">
	/** One prepared message: read it, change it, try it, send it, start what waits for it. */
	import { enhance } from '$app/forms';
	import type { PageData } from './$types';
	import Card from '../../../components/Card.svelte';
	import ConfirmModal from '../../../profile/components/ConfirmModal.svelte';

	interface Props {
		notice: PageData['notices'][number];
		result: { error?: string; done?: string } | null;
	}
	let { notice, result }: Props = $props();

	let busy = $state(false);
	let asking = $state<'test' | 'send' | 'live' | null>(null);
	let testButton = $state<HTMLButtonElement>();
	let sendButton = $state<HTMLButtonElement>();
	let liveButton = $state<HTMLButtonElement>();

	const people = (count: number) => (count === 1 ? '1 person' : `${count} people`);

	const editable = $derived(notice.status === 'waiting');
	const canSend = $derived(notice.left > 0 && ['waiting', 'partly'].includes(notice.status));
	const canGoLive = $derived(
		notice.waits.length > 0 &&
			(['partly', 'sent'].includes(notice.status) || (editable && !notice.others)) &&
			(notice.reached > 0 || !notice.others)
	);

	const statuses = {
		waiting: { label: 'Waiting for you', style: 'bg-amber-100 text-amber-700' },
		sending: { label: 'Sending', style: 'bg-blue-100 text-blue-700' },
		partly: { label: 'Not everyone has it', style: 'bg-amber-100 text-amber-700' },
		sent: { label: 'Sent', style: 'bg-green-100 text-green-700' },
		live: { label: 'Live', style: 'bg-green-100 text-green-700' }
	};
	const status = $derived(statuses[notice.status]);

	const day = (date: Date) =>
		date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

	const inputClass =
		'mt-1 block w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-sm text-[var(--dash-text)]';
	const quietButton =
		'rounded border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] hover:bg-[var(--dash-bg)] disabled:opacity-50';
	const mainButton =
		'rounded bg-[var(--dash-primary)] px-3 py-2 text-sm text-white hover:bg-[var(--dash-primary-hover)] disabled:opacity-50';

	function confirmed() {
		const button = asking && { test: testButton, send: sendButton, live: liveButton }[asking];
		asking = null;
		button?.form?.requestSubmit(button);
	}
</script>

{#snippet field(name: string, label: string, value: string, rows = 0)}
	<label class="block text-sm font-medium text-[var(--dash-text)]">
		{label}
		{#if !editable}
			<span class="mt-1 block font-normal whitespace-pre-line text-[var(--dash-text-secondary)]">
				{value}
			</span>
		{:else if rows > 0}
			<textarea {name} {rows} {value} required class={inputClass}></textarea>
		{:else}
			<input {name} {value} required maxlength="200" class={inputClass} />
		{/if}
	</label>
{/snippet}

<Card padding="responsive">
	<form
		method="POST"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update({ reset: false });
				busy = false;
			};
		}}
		class="space-y-4"
	>
		<input type="hidden" name="key" value={notice.key} />

		<div class="flex flex-wrap items-center gap-2 text-sm text-[var(--dash-text-secondary)]">
			<span class="rounded px-1.5 py-0.5 text-xs {status.style}">{status.label}</span>
			<span>{notice.reached} of {people(notice.reached + notice.left)} have it</span>
			{#if notice.unconfirmed > 0}
				<span>· {notice.unconfirmed} never confirmed their address</span>
			{/if}
			{#if notice.demo + notice.unreachable > 0}
				<span>· left out: {notice.demo} demo, {notice.unreachable} without a mailbox</span>
			{/if}
		</div>

		{#if notice.waits.length > 0}
			<div class="flex flex-wrap items-center gap-2 text-sm text-[var(--dash-text)]">
				<span>
					{notice.liveAt ? `Live since ${day(notice.liveAt)}:` : 'Off until you put it live:'}
				</span>
				{#each notice.waits as change (change)}
					<span class="rounded-full border border-[var(--dash-border)] px-2 py-0.5 text-xs">
						{change}
					</span>
				{/each}
			</div>
		{/if}

		<h2 class="text-base font-semibold text-[var(--dash-text)]">Mail</h2>
		{@render field('subject', 'Subject', notice.subject)}
		{@render field('text', 'Text', notice.text, 22)}

		<h2 class="text-base font-semibold text-[var(--dash-text)]">Notification in the app</h2>
		{@render field('appTitle', 'Title', notice.appTitle)}
		{@render field('appMessage', 'Message', notice.appMessage, 3)}

		{#if notice.failed.length > 0}
			<ul class="space-y-1 text-sm text-[var(--dash-error)]">
				{#each notice.failed as failure (failure.email)}
					<li>{failure.email}: {failure.error}</li>
				{/each}
			</ul>
		{/if}

		<div class="flex flex-wrap items-center gap-2">
			{#if editable}
				<button formaction="?/save" disabled={busy} class={quietButton}>Save</button>
				<button type="button" disabled={busy} onclick={() => (asking = 'test')} class={quietButton}>
					Send a test to me
				</button>
			{/if}
			{#if canSend}
				<button type="button" disabled={busy} onclick={() => (asking = 'send')} class={mainButton}>
					Send to {people(notice.left)}
				</button>
			{/if}
			{#if canGoLive}
				<button
					type="button"
					disabled={busy}
					onclick={() => (asking = 'live')}
					class={canSend ? quietButton : mainButton}
				>
					Put it live
				</button>
			{/if}
			{#if result?.error}
				<p role="alert" class="text-sm text-[var(--dash-error)]">{result.error}</p>
			{:else if result?.done}
				<p role="status" class="text-sm text-green-600">{result.done}</p>
			{/if}
		</div>

		<!-- Pressed by the question below, so that it posts the form as it stands. -->
		<button bind:this={testButton} formaction="?/test" hidden aria-hidden="true">Test</button>
		<button bind:this={sendButton} formaction="?/send" hidden aria-hidden="true">Send</button>
		<button bind:this={liveButton} formaction="?/live" hidden aria-hidden="true">Live</button>
	</form>
</Card>

<ConfirmModal
	isOpen={asking === 'test'}
	variant="primary"
	title="Send a test to yourself?"
	message="Only you get the mail. Your changes to the text are saved."
	confirmLabel="Send test"
	onConfirm={confirmed}
	onCancel={() => (asking = null)}
/>
<ConfirmModal
	isOpen={asking === 'send'}
	variant="primary"
	title="Send to {people(notice.left)}?"
	message="They get the mail and the notification right away. After this the text can’t be changed."
	confirmLabel="Send"
	onConfirm={confirmed}
	onCancel={() => (asking = null)}
/>
<ConfirmModal
	isOpen={asking === 'live'}
	variant="primary"
	title="Put it live?"
	message={notice.left > 0 && notice.others
		? `${people(notice.left)} did not get the message yet. This can’t be switched off again.`
		: 'It starts for everyone at once, and can’t be switched off again.'}
	confirmLabel="Put it live"
	onConfirm={confirmed}
	onCancel={() => (asking = null)}
/>
