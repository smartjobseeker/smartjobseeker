<script lang="ts">
	/**
	 * The applicant's profiles on any other site: a name and an address each,
	 * with the site's own icon. We suggest the name from the domain; they can
	 * call it what they like.
	 *
	 * `value` is what can be saved, or null while a row is half typed. The parent
	 * holds its save on null, because leaving the row out would delete the
	 * profile it was a moment ago.
	 */
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faGlobe, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';
	import {
		MAX_OTHER_PROFILES,
		MAX_PROFILE_NAME,
		NEW_PROFILE_DOCUMENTS,
		newProfileId,
		profileHost,
		profileUrl,
		suggestedProfileName,
		PROFILE_DOCUMENTS,
		type OtherProfile,
		type ProfileDocument
	} from '#lib/other-profiles.ts';

	interface Props {
		initial: OtherProfile[];
		onchange: (value: OtherProfile[] | null) => void;
	}

	let { initial, onchange }: Props = $props();

	interface Row {
		id: string;
		name: string;
		url: string;
		documents: ProfileDocument[];
		/** The host whose icon shows: set on leaving the field, not per keystroke. */
		host: string | null;
		noIcon: boolean;
		/** Left once, so an address that is not one may be called that. */
		visited: boolean;
	}

	const rowOf = ({ id, name, url, documents }: OtherProfile): Row => ({
		id,
		name,
		url,
		documents,
		host: profileHost(url),
		noIcon: false,
		visited: false
	});

	// The parent's field owns the value after this; `show` puts an undo back.
	let rows = $state<Row[]>(untrack(() => initial).map(rowOf));

	function valueOf(list: Row[]): OtherProfile[] | null {
		const out: OtherProfile[] = [];
		for (const row of list) {
			// A row nobody filled in is not a profile yet.
			if (!row.url.trim() && !row.name.trim()) continue;
			const url = profileUrl(row.url);
			if (!url) return null;
			out.push({
				id: row.id,
				name: row.name.trim() || suggestedProfileName(url),
				url,
				documents: row.documents
			});
		}
		return out;
	}

	/**
	 * The last value the rows gave the parent. A save of that very value must
	 * leave them alone: another row may be half typed by the time it lands.
	 */
	let given = untrack(() => JSON.stringify(initial));

	/** Put a value on screen that didn't come from the rows: an undo. */
	export function show(value: OtherProfile[]) {
		const text = JSON.stringify(value);
		if (text === given) return;
		given = text;
		rows = value.map(rowOf);
	}

	function changed() {
		const value = valueOf(rows);
		if (value) given = JSON.stringify(value);
		onchange(value);
	}

	function leaveUrl(row: Row) {
		row.visited = true;
		const host = profileHost(row.url);
		// Their own name for the site stays; one we filled in follows the address.
		if (!row.name.trim() || row.name === suggestedProfileName(row.host)) {
			row.name = suggestedProfileName(host);
		}
		if (host !== row.host) {
			row.host = host;
			row.noIcon = false;
		}
		changed();
	}

	function showOn(row: Row, documents: ProfileDocument[]) {
		row.documents = documents;
		changed();
	}

	function add() {
		rows.push(
			rowOf({ id: newProfileId(), name: '', url: '', documents: [...NEW_PROFILE_DOCUMENTS] })
		);
	}

	function remove(row: Row) {
		rows = rows.filter((r) => r.id !== row.id);
		changed();
	}

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
</script>

{#if rows.length > 0}
	<ul class="mb-3 space-y-3">
		{#each rows as row (row.id)}
			{@const wrong = row.visited && !!(row.url.trim() || row.name.trim()) && !profileUrl(row.url)}
			<li class="flex items-start gap-2">
				<span class="flex h-10 w-5 shrink-0 items-center justify-center">
					{#if row.host && !row.noIcon}
						<img
							src="/api/site-logo/{row.host}"
							alt=""
							class="h-5 w-5 rounded-sm object-contain"
							onerror={() => (row.noIcon = true)}
						/>
					{:else}
						<FontAwesomeIcon icon={faGlobe} class="h-4 w-4 text-[var(--dash-text-muted)]" />
					{/if}
				</span>
				<div class="grid min-w-0 flex-1 grid-cols-1 gap-2 md:grid-cols-[2fr_1fr_11rem]">
					<div>
						<input
							type="url"
							bind:value={row.url}
							oninput={changed}
							onchange={() => leaveUrl(row)}
							autocomplete="off"
							aria-label="Address of your profile"
							aria-invalid={wrong}
							placeholder="https://gitlab.com/yourusername"
							class={inputClass}
						/>
						{#if wrong}
							<p class="mt-1 text-sm text-[var(--dash-error)]">
								Enter the web address of your profile, such as https://gitlab.com/yourusername. It
								isn't saved yet.
							</p>
						{/if}
					</div>
					<input
						type="text"
						bind:value={row.name}
						oninput={changed}
						onchange={() => (row.visited = true)}
						maxlength={MAX_PROFILE_NAME}
						autocomplete="off"
						aria-label="Name of the site"
						placeholder={suggestedProfileName(row.url) || 'Name'}
						class={inputClass}
					/>
					<select
						value={row.documents.length > 1 ? 'both' : (row.documents[0] ?? 'none')}
						onchange={(e) => {
							const picked = e.currentTarget.value;
							showOn(
								row,
								PROFILE_DOCUMENTS.filter((d) => picked === 'both' || picked === d)
							);
						}}
						aria-label="Documents that show {row.name.trim() || 'this profile'}"
						class="{inputClass} {row.documents.length > 0
							? 'text-[var(--dash-text)]'
							: 'text-[var(--dash-text-muted)]'}"
					>
						<option value="none">Not on resume/CV</option>
						<option value="both">Resume and CV</option>
						<option value="resume">Resume only</option>
						<option value="cv">CV only</option>
					</select>
				</div>
				<button
					type="button"
					onclick={() => remove(row)}
					class="flex h-10 items-center p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-error)]"
					title="Remove this profile"
					aria-label="Remove {row.name.trim() || 'this profile'}"
				>
					<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
				</button>
			</li>
		{/each}
	</ul>
{/if}

{#if rows.length < MAX_OTHER_PROFILES}
	<button
		type="button"
		onclick={add}
		class="flex items-center gap-1 text-sm text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
	>
		<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
		Add profile
	</button>
{/if}
