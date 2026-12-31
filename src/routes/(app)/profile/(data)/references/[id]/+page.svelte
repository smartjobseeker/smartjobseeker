<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faQuoteLeft } from '@fortawesome/free-solid-svg-icons';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';
	import DeleteEntry from '../../../components/DeleteEntry.svelte';
	import Card from '../../../../components/Card.svelte';

	let { data }: { data: PageData } = $props();

	// The fields and their auto-save baseline start from `data` once, at mount,
	// and follow it (`follow`): a change applied by an agent mounts the page again.
	const loaded = untrack(() => data);

	let reference = $derived(data.reference);
	let showDeleteConfirm = $state(false);

	type ReferenceBasics = {
		author: string;
		authorPosition: string;
		authorEmail: string;
		authorPhone: string;
		text: string;
	};
	function basicsOf(r: PageData['reference']): ReferenceBasics {
		return {
			author: r.author || '',
			authorPosition: r.author_position || '',
			authorEmail: r.author_email || '',
			authorPhone: r.author_phone || '',
			text: r.text || ''
		};
	}
	/** Form state as the API expects it. Both sides of the diff go through here. */
	function basicsBody(v: ReferenceBasics) {
		return {
			author: v.author,
			author_position: v.authorPosition,
			author_email: v.authorEmail,
			author_phone: v.authorPhone,
			text: v.text
		};
	}

	const loadedBasics = basicsOf(loaded.reference);
	let editAuthor = $state(loadedBasics.author);
	let editAuthorPosition = $state(loadedBasics.authorPosition);
	let editAuthorEmail = $state(loadedBasics.authorEmail);
	let editAuthorPhone = $state(loadedBasics.authorPhone);
	let editText = $state(loadedBasics.text);

	const basicsField = autoSaveField<ReferenceBasics>({
		armOnInteraction: true,
		initial: { ...loadedBasics },
		follow: () => basicsOf(data.reference),
		save: async (v, prev) => {
			const body = patchBody(basicsBody(v), basicsBody(prev));
			if (!body) return;

			const response = await fetch(`/api/profile-section/reference/${reference.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
		},
		onSaved: (v) => {
			fieldHistory.saved('reference', reference.id);
			editAuthor = v.author;
			editAuthorPosition = v.authorPosition;
			editAuthorEmail = v.authorEmail;
			editAuthorPhone = v.authorPhone;
			editText = v.text;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() =>
		basicsField.set({
			author: editAuthor,
			authorPosition: editAuthorPosition,
			authorEmail: editAuthorEmail,
			authorPhone: editAuthorPhone,
			text: editText
		})
	);
</script>

<svelte:head>
	<title>{reference.author || 'Reference'} - References - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6" use:armOn={basicsField.arm}>
	<div class="flex items-center gap-4">
		<a
			href={resolve('/(app)/profile/(data)/references')}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All References</span>
		</a>
	</div>

	<div class="flex items-center gap-4">
		<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--dash-bg)]">
			<FontAwesomeIcon icon={faQuoteLeft} class="h-6 w-6 text-[var(--dash-primary)]" />
		</div>
		<div>
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">Edit Reference</h1>
			<p class="text-[var(--dash-text-secondary)]">
				{reference.author}
				{#if reference.author_position}
					- {reference.author_position}{/if}
			</p>
		</div>
	</div>

	<Card padding="lg">
		<div class="space-y-4">
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div class="group/field">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-author" class="block text-sm font-medium text-[var(--dash-text)]">
							Author Name <span class="text-[var(--dash-error)]">*</span>
						</label>
						<FieldHistory
							entity="reference"
							id={reference.id}
							field="author"
							label="Author Name"
							onrestore={(v) => (editAuthor = v)}
						/>
					</div>
					<input
						type="text"
						id="edit-author"
						bind:value={editAuthor}
						required
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<TranslatableField
					entity="reference"
					id={reference.id}
					history
					field="author_position"
					label="Position"
					bind:value={editAuthorPosition}
					placeholder="e.g., CTO at Company Inc."
				/>

				<div class="group/field">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-email" class="block text-sm font-medium text-[var(--dash-text)]">
							Email Address
						</label>
						<FieldHistory
							entity="reference"
							id={reference.id}
							field="author_email"
							label="Email Address"
							onrestore={(v) => (editAuthorEmail = v)}
						/>
					</div>
					<input
						type="email"
						id="edit-email"
						bind:value={editAuthorEmail}
						placeholder="e.g., alex@example.com"
						autocomplete="off"
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<div class="group/field">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-phone" class="block text-sm font-medium text-[var(--dash-text)]">
							Phone Number
						</label>
						<FieldHistory
							entity="reference"
							id={reference.id}
							field="author_phone"
							label="Phone Number"
							onrestore={(v) => (editAuthorPhone = v)}
						/>
					</div>
					<input
						type="tel"
						id="edit-phone"
						bind:value={editAuthorPhone}
						placeholder="e.g., +1 555 0100"
						autocomplete="off"
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>
			</div>

			<p class="text-xs text-[var(--dash-text-muted)]">
				Contact details are for you to hand to a recruiter who asks for references. They are never
				shown on a shared CV or resume.
			</p>

			<TranslatableField
				entity="reference"
				id={reference.id}
				history
				field="text"
				label="Reference Text"
				multiline
				rows={6}
				maxRows={16}
				bind:value={editText}
			/>
		</div>
		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={basicsField} />
		</div>
	</Card>

	<DeleteEntry
		what="this reference"
		consequence="This cannot be undone."
		onclick={() => (showDeleteConfirm = true)}
	/>
</div>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Reference"
	message="Are you sure you want to delete this reference? This action cannot be undone."
	confirmLabel="Delete"
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/profile/references?/delete';
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = 'id';
		input.value = String(reference.id);
		form.appendChild(input);
		document.body.appendChild(form);
		form.submit();
	}}
/>
