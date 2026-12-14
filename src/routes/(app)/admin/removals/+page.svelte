<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { page as appPage } from '$app/state';
	import Card from '../../components/Card.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// What was typed comes back when the server refuses it, so nothing has to
	// be typed twice.
	let kept = $derived(form && 'values' in form ? form.values : null);

	let timezone = $derived((appPage.data.userTimezone as string | null) ?? undefined);

	function formatWhen(value: Date | string): string {
		return new Date(value).toLocaleString('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			timeZone: timezone
		});
	}

	const boxClass =
		'w-full rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none';
</script>

<svelte:head>
	<title>Removal Requests - Admin - Smart Job Seeker</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-6">
	<div class="space-y-2">
		<h2 class="text-xl font-bold text-[var(--dash-text)]">Removal requests</h2>
		<p class="text-sm text-[var(--dash-text-secondary)]">
			People named in job postings who asked to be taken out of them: a recruiter, a contact. Enter
			what to look for. From then on every import leaves it out, before an AI model reads the page,
			and what is already stored is cleaned within a few minutes and checked again every day.
		</p>
		<p class="text-sm text-[var(--dash-text-secondary)]">
			A full name is removed wherever it stands, in any case and across markup, so someone else of
			the same name goes too. A phone number is found however it is spaced. Anything else is found
			as it is written here, so enter each spelling the person gives you.
		</p>
		<p class="text-sm text-[var(--dash-text-secondary)]">
			Left alone: postings a user typed in themselves, and their own letters, notes and
			conversations. Search logs and backups keep an older copy for 30 days at most.
		</p>
	</div>

	{#if form && 'error' in form && form.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
			{#if 'sample' in form && form.sample && form.sample.length > 0}
				<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
					Some of them, as they would read afterwards:
				</p>
				<ul class="mt-1 list-disc pl-5 text-xs text-[var(--dash-text-secondary)]">
					{#each form.sample as posting (posting.id)}
						<li>{posting.title ?? '(no title)'}, {posting.company ?? '(no company)'}</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
	{#if form && 'added' in form}
		<div
			class="rounded-lg border border-[var(--dash-success)] bg-[var(--dash-success-light)] p-3 text-sm text-[var(--dash-text)]"
		>
			On the list. Imports leave these details out from now on.
			{#if form.found > 0}
				They are in {form.found} imported {form.found === 1 ? 'posting' : 'postings'} now, cleaned within
				a few minutes together with the copies: this page shows when.
			{:else}
				No imported posting holds them now. The copies are checked within a few minutes: this page
				shows when.
			{/if}
		</div>
	{/if}

	<Card padding="lg">
		<form method="POST" action="?/add" use:enhance class="space-y-4">
			<h3 class="font-medium text-[var(--dash-text)]">Add a request</h3>
			<div class="grid gap-4 sm:grid-cols-2">
				<div>
					<label
						for="removal-names"
						class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
					>
						Names
					</label>
					<textarea
						id="removal-names"
						name="names"
						rows="3"
						class={boxClass}
						style="--tw-ring-color: var(--dash-primary);"
						placeholder="First and last name, one spelling per line">{kept?.names ?? ''}</textarea
					>
				</div>
				<div>
					<label
						for="removal-emails"
						class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
					>
						Email addresses
					</label>
					<textarea
						id="removal-emails"
						name="emails"
						rows="3"
						class={boxClass}
						style="--tw-ring-color: var(--dash-primary);"
						placeholder="One per line">{kept?.emails ?? ''}</textarea
					>
				</div>
				<div>
					<label
						for="removal-phones"
						class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
					>
						Phone numbers
					</label>
					<textarea
						id="removal-phones"
						name="phones"
						rows="3"
						class={boxClass}
						style="--tw-ring-color: var(--dash-primary);"
						placeholder="One per line, written any way">{kept?.phones ?? ''}</textarea
					>
				</div>
				<div>
					<label
						for="removal-texts"
						class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
					>
						Anything else
					</label>
					<textarea
						id="removal-texts"
						name="texts"
						rows="3"
						class={boxClass}
						style="--tw-ring-color: var(--dash-primary);"
						placeholder="A profile link or a handle, one per line, as it is written"
						>{kept?.texts ?? ''}</textarea
					>
				</div>
			</div>
			<div>
				<label for="removal-note" class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]">
					Where the request came from
				</label>
				<input
					id="removal-note"
					name="note"
					type="text"
					maxlength="500"
					value={kept?.note ?? ''}
					class={boxClass}
					style="--tw-ring-color: var(--dash-primary);"
					placeholder="A ticket number. Nothing more about the person."
				/>
			</div>
			{#if form && 'confirm' in form && form.confirm}
				<label class="flex items-center gap-2 text-sm text-[var(--dash-text)]">
					<input type="checkbox" name="anyway" />
					Add it anyway
				</label>
			{/if}
			<button
				type="submit"
				class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:opacity-90"
			>
				Add to the list
			</button>
		</form>
	</Card>

	{#if data.removals.length === 0}
		<p class="text-sm text-[var(--dash-text-secondary)]">Nobody is on the list.</p>
	{:else}
		<ul class="space-y-3">
			{#each data.removals as removal (removal.id)}
				<li class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<div class="space-y-1 text-sm text-[var(--dash-text)]">
							{#if removal.names.length > 0}
								<p>
									<span class="text-[var(--dash-text-muted)]">Names:</span>
									{removal.names.join(', ')}
								</p>
							{/if}
							{#if removal.emails.length > 0}
								<p>
									<span class="text-[var(--dash-text-muted)]">Addresses:</span>
									{removal.emails.join(', ')}
								</p>
							{/if}
							{#if removal.phones.length > 0}
								<p>
									<span class="text-[var(--dash-text-muted)]">Numbers:</span>
									{removal.phones.join(', ')}
								</p>
							{/if}
							{#if removal.texts.length > 0}
								<p>
									<span class="text-[var(--dash-text-muted)]">Also:</span>
									{removal.texts.join(', ')}
								</p>
							{/if}
							<p class="text-xs text-[var(--dash-text-muted)]">
								Added {formatWhen(removal.date_created)}{removal.note ? `, ${removal.note}` : ''}.
								{#if removal.last_applied_at}
									Stored postings last checked {formatWhen(removal.last_applied_at)}. That check
									found {removal.last_changed ?? 0} to clean, for the whole list.
								{:else}
									Stored postings are checked within a few minutes.
								{/if}
							</p>
						</div>
						<form method="POST" action="?/remove" use:enhance>
							<input type="hidden" name="id" value={removal.id} />
							<button
								type="submit"
								class="rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-text-muted)]"
								title="For a person who asks to be off this list too. What was taken out stays out; a later import can bring it back."
							>
								Take off the list
							</button>
						</form>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>
