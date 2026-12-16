<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { remountOnAppliedChange } from '#lib/components/applied-change.svelte.ts';
	import { resolve } from '$app/paths';
	import { invalidate } from '$app/navigation';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCertificate, faTrash } from '@fortawesome/free-solid-svg-icons';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';
	import CertificateSkills from '../../../components/CertificateSkills.svelte';
	import CertificateFile from '../../../components/CertificateFile.svelte';
	import CertificateVersions from '../../../components/CertificateVersions.svelte';
	import Card from '../../../../components/Card.svelte';
	import { CERTIFICATES_DEP } from '../certificates-dep';

	let { data }: { data: PageData } = $props();

	// The fields and their auto-save baseline start from `data` once, at mount;
	// a proposal applied from the chat panel mounts the page again. The skills,
	// file and tags below save themselves and follow `data`.
	remountOnAppliedChange();
	const loaded = untrack(() => data);

	let certificate = $derived(data.certificate);
	let showDeleteConfirm = $state(false);

	// The library versions a certificate's tags can name, for its tags popup.
	let versionSlugs = $state<string[]>([]);
	$effect(() => {
		fetch('/api/profile-versions')
			.then((res) => (res.ok ? res.json() : []))
			.then((slugs: string[]) => (versionSlugs = slugs))
			.catch(() => {});
	});

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		return new Date(date).toISOString().split('T')[0];
	}

	type CertificateBasics = {
		name: string;
		issuer: string;
		date: string;
		expiryDate: string;
		credentialId: string;
		url: string;
	};
	function basicsOf(c: PageData['certificate']): CertificateBasics {
		return {
			name: c.name || '',
			issuer: c.issuer || '',
			date: formatDate(c.date),
			expiryDate: formatDate(c.expiry_date),
			credentialId: c.credential_id || '',
			url: c.url || ''
		};
	}
	/** Form state as the API expects it. Both sides of the diff go through here. */
	function basicsBody(v: CertificateBasics) {
		return {
			name: v.name,
			issuer: v.issuer,
			date: v.date || null,
			expiry_date: v.expiryDate || null,
			credential_id: v.credentialId,
			url: v.url
		};
	}

	const loadedBasics = basicsOf(loaded.certificate);
	let editName = $state(loadedBasics.name);
	let editIssuer = $state(loadedBasics.issuer);
	let editDate = $state(loadedBasics.date);
	let editExpiryDate = $state(loadedBasics.expiryDate);
	let editCredentialId = $state(loadedBasics.credentialId);
	let editUrl = $state(loadedBasics.url);

	const basicsField = autoSaveField<CertificateBasics>({
		armOnInteraction: true,
		initial: { ...loadedBasics },
		save: async (v, prev) => {
			const body = patchBody(basicsBody(v), basicsBody(prev));
			if (!body) return;

			const response = await fetch(`/api/profile-section/certificate/${certificate.id}`, {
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
			editName = v.name;
			editIssuer = v.issuer;
			editDate = v.date;
			editExpiryDate = v.expiryDate;
			editCredentialId = v.credentialId;
			editUrl = v.url;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() =>
		basicsField.set({
			name: editName,
			issuer: editIssuer,
			date: editDate,
			expiryDate: editExpiryDate,
			credentialId: editCredentialId,
			url: editUrl
		})
	);

	const refresh = () => invalidate(CERTIFICATES_DEP);
</script>

<svelte:head>
	<title>{certificate.name || 'Certificate'} - Certificates - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6" use:armOn={basicsField.arm}>
	<div class="flex items-center gap-4">
		<a
			href={resolve('/(app)/profile/(data)/certificates')}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All Certificates</span>
		</a>
	</div>

	<div class="flex items-center gap-4">
		<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--dash-bg)]">
			<FontAwesomeIcon icon={faCertificate} class="h-6 w-6 text-[var(--dash-primary)]" />
		</div>
		<div>
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">Edit Certificate</h1>
			<p class="text-[var(--dash-text-secondary)]">
				{certificate.name}
				{#if certificate.issuer}
					- {certificate.issuer}{/if}
			</p>
		</div>
	</div>

	<Card padding="lg">
		<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Basic Information</h2>
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			<div>
				<label for="edit-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
					Certificate Name <span class="text-[var(--dash-error)]">*</span>
				</label>
				<input
					type="text"
					id="edit-name"
					bind:value={editName}
					required
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div>
				<label for="edit-issuer" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
					Issuer
				</label>
				<input
					type="text"
					id="edit-issuer"
					bind:value={editIssuer}
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div>
				<label for="edit-date" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
					Issue Date
				</label>
				<input
					type="date"
					id="edit-date"
					bind:value={editDate}
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div>
				<label
					for="edit-expiry-date"
					class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
				>
					Expiration Date
				</label>
				<input
					type="date"
					id="edit-expiry-date"
					bind:value={editExpiryDate}
					min={editDate || undefined}
					aria-describedby="edit-expiry-date-hint"
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
				<p id="edit-expiry-date-hint" class="mt-1 text-xs text-[var(--dash-text-muted)]">
					Leave empty if it does not expire.
				</p>
			</div>

			<div>
				<label
					for="edit-credential-id"
					class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
				>
					Credential ID
				</label>
				<input
					type="text"
					id="edit-credential-id"
					bind:value={editCredentialId}
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>

			<div>
				<label for="edit-url" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
					Credential URL
				</label>
				<input
					type="url"
					id="edit-url"
					bind:value={editUrl}
					placeholder="e.g., https://www.credly.com/..."
					class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				/>
			</div>
		</div>
		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={basicsField} />
		</div>
	</Card>

	<Card padding="lg">
		<CertificateSkills
			certificateId={certificate.id}
			profileId={data.profileId}
			skills={certificate.certificate_skills}
			onChanged={refresh}
		/>
	</Card>

	<Card padding="lg">
		<CertificateFile
			certificateId={certificate.id}
			file={certificate.file
				? {
						name: certificate.file.filename_download,
						type: certificate.file.type,
						size: certificate.file.filesize
					}
				: null}
			onChanged={refresh}
		/>
	</Card>

	<Card padding="lg">
		<CertificateVersions
			certificateId={certificate.id}
			name={certificate.name}
			tags={certificate.tags}
			{versionSlugs}
			onChanged={refresh}
		/>
	</Card>

	<Card padding="lg">
		<div class="space-y-3">
			<div class="mb-2 flex items-center gap-2">
				<FontAwesomeIcon icon={faTrash} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
				<h2 class="text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
					Danger Zone
				</h2>
			</div>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				Permanently remove this certificate, its skills and its file.
			</p>
			<button
				type="button"
				onclick={() => (showDeleteConfirm = true)}
				class="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/20"
			>
				<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
				Delete Certificate
			</button>
		</div>
	</Card>
</div>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Certificate"
	message="Are you sure you want to delete this certificate, its skills and its file? This action cannot be undone."
	confirmLabel="Delete"
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/profile/certificates?/delete';
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = 'id';
		input.value = String(certificate.id);
		form.appendChild(input);
		document.body.appendChild(form);
		form.submit();
	}}
/>
