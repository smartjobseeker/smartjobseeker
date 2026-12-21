<script lang="ts">
	/**
	 * The people on this application: the recruiter, the hiring manager, the
	 * interviewers, anyone else the applicant deals with, with how to reach them.
	 *
	 * A person belongs to the profile, so someone already on another application
	 * is added from the list rather than typed again, and their details are
	 * shared. Their role is this application's. Saved a person at a time through
	 * `/api/applications/[id]/people` (schema.ts, `people`, says why they are
	 * rows of their own).
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faEnvelope,
		faLink,
		faPen,
		faPhone,
		faPlus,
		faUsers,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import { contactRoles, getContactRoleLabel } from '#lib/application-records.ts';
	import { linkLabel, telHref, type ApplicationPerson } from '#lib/people.ts';

	interface Props {
		applicationId: number;
		people: ApplicationPerson[];
		profilePeople: { id: number; name: string; organisation: string | null }[];
	}

	let { applicationId, people, profilePeople }: Props = $props();

	// Follow the page's data (a reload, an agent's change applied elsewhere),
	// and take each save's answer in between.
	let list = $derived(people);
	let everyone = $derived(profilePeople);

	const base = $derived(`/api/applications/${applicationId}/people`);

	let error = $state<string | null>(null);
	let busy = $state(false);

	/** The person being edited, by id, or 'new' for the add form. */
	let editing = $state<number | 'new' | null>(null);
	/** The person whose removal is waiting for a second click. */
	let removing = $state<number | null>(null);

	// The form. `existing` is a person already on the profile, picked instead of
	// typing someone new.
	let existing = $state('');
	let draft = $state({
		name: '',
		role: '',
		job_title: '',
		organisation: '',
		email: '',
		phone: '',
		links: '',
		note: ''
	});

	/** People on the profile who are not on this application yet. */
	let addable = $derived(everyone.filter((p) => !list.some((on) => on.id === p.id)));

	function startEdit(target: ApplicationPerson | 'new') {
		error = null;
		removing = null;
		existing = '';
		editing = target === 'new' ? 'new' : target.id;
		const p = target === 'new' ? null : target;
		draft = {
			name: p?.name ?? '',
			role: p?.role ?? '',
			job_title: p?.job_title ?? '',
			organisation: p?.organisation ?? '',
			email: p?.email ?? '',
			phone: p?.phone ?? '',
			links: p?.links.join('\n') ?? '',
			note: p?.note ?? ''
		};
	}

	async function send(url: string, method: string, body?: unknown): Promise<boolean> {
		if (busy) return false;
		busy = true;
		error = null;
		try {
			const res = await fetch(url, {
				method,
				headers: body ? { 'Content-Type': 'application/json' } : undefined,
				body: body ? JSON.stringify(body) : undefined
			});
			const answer = await res.json().catch(() => null);
			if (!res.ok) {
				error = answer?.message ?? answer?.error ?? "Couldn't save that.";
				return false;
			}
			list = answer.people;
			everyone = answer.profilePeople;
			return true;
		} catch {
			error = "Couldn't save that.";
			return false;
		} finally {
			busy = false;
		}
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (editing === null) return;
		const role = draft.role || null;
		const saved =
			editing === 'new'
				? existing
					? await send(base, 'POST', { person_id: Number(existing), role })
					: await send(base, 'POST', { ...draft, role })
				: await send(`${base}/${editing}`, 'PATCH', { ...draft, role });
		if (saved) editing = null;
	}

	async function remove(person: ApplicationPerson) {
		if (removing !== person.id) {
			removing = person.id;
			return;
		}
		if (await send(`${base}/${person.id}`, 'DELETE')) removing = null;
	}

	function describe(person: ApplicationPerson): string {
		return [getContactRoleLabel(person.role), person.job_title, person.organisation]
			.filter(Boolean)
			.join(' · ');
	}

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
	const labelClass = 'mb-1 block text-xs font-medium text-[var(--dash-text)]';
</script>

{#snippet editor()}
	<!-- novalidate: a bare host is a fine link (the server puts https:// in
	     front), and the browser's own checks would refuse the submit without
	     saying why. -->
	<form
		onsubmit={save}
		novalidate
		class="space-y-3 rounded-lg border border-[var(--dash-border)] p-3"
	>
		{#if editing === 'new' && addable.length > 0}
			<div>
				<label for="person-existing" class={labelClass}>Someone already in your applications</label>
				<select id="person-existing" bind:value={existing} class={inputClass}>
					<option value="">No, someone new</option>
					{#each addable as p (p.id)}
						<option value={String(p.id)}>
							{p.name}{p.organisation ? ` (${p.organisation})` : ''}
						</option>
					{/each}
				</select>
			</div>
		{/if}

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			{#if !existing}
				<div>
					<label for="person-name" class={labelClass}>Name</label>
					<!-- svelte-ignore a11y_autofocus -->
					<input
						id="person-name"
						autocomplete="off"
						autofocus
						bind:value={draft.name}
						maxlength={200}
						class={inputClass}
					/>
				</div>
			{/if}
			<div>
				<label for="person-role" class={labelClass}>Role on this application</label>
				<select id="person-role" bind:value={draft.role} class={inputClass}>
					<option value="">Not said</option>
					{#each contactRoles as role (role.value)}
						<option value={role.value}>{role.label}</option>
					{/each}
				</select>
			</div>
			{#if !existing}
				<div>
					<label for="person-title" class={labelClass}>Job title</label>
					<input
						id="person-title"
						autocomplete="off"
						bind:value={draft.job_title}
						maxlength={200}
						placeholder="e.g. Head of Engineering"
						class={inputClass}
					/>
				</div>
				<div>
					<label for="person-organisation" class={labelClass}>Works at</label>
					<input
						id="person-organisation"
						autocomplete="off"
						bind:value={draft.organisation}
						maxlength={200}
						placeholder="The company or the agency"
						class={inputClass}
					/>
				</div>
				<div>
					<label for="person-email" class={labelClass}>Email</label>
					<input
						id="person-email"
						type="email"
						autocomplete="off"
						bind:value={draft.email}
						maxlength={320}
						class={inputClass}
					/>
				</div>
				<div>
					<label for="person-phone" class={labelClass}>Phone</label>
					<input
						id="person-phone"
						type="tel"
						autocomplete="off"
						bind:value={draft.phone}
						maxlength={50}
						class={inputClass}
					/>
				</div>
				<div class="sm:col-span-2">
					<label for="person-links" class={labelClass}>Links, one per line</label>
					<textarea
						id="person-links"
						rows="2"
						bind:value={draft.links}
						placeholder="Their LinkedIn profile, a personal site"
						class={inputClass}></textarea>
				</div>
				<div class="sm:col-span-2">
					<label for="person-note" class={labelClass}>Note</label>
					<textarea
						id="person-note"
						rows="2"
						bind:value={draft.note}
						maxlength={2000}
						placeholder="e.g. Met at the first interview; prefers a call to email"
						class={inputClass}></textarea>
				</div>
			{/if}
		</div>

		{#if editing !== 'new'}
			<p class="text-xs text-[var(--dash-text-muted)]">
				Their details are the same on every application they are on. The role is this one's.
			</p>
		{/if}

		<div class="flex gap-2">
			<button
				type="submit"
				disabled={busy || (!existing && !draft.name.trim())}
				class="rounded-md bg-[var(--dash-primary)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				{busy ? 'Saving…' : editing === 'new' ? 'Add' : 'Save'}
			</button>
			<button
				type="button"
				onclick={() => (editing = null)}
				class="rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				Cancel
			</button>
		</div>
	</form>
{/snippet}

<div id="people" class="scroll-mt-6">
	<Card padding="lg">
		<div class="space-y-4">
			<div class="flex items-center gap-2">
				<FontAwesomeIcon icon={faUsers} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
				<h2 class="text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
					People
				</h2>
			</div>

			{#if list.length === 0 && editing !== 'new'}
				<p class="text-sm text-[var(--dash-text-secondary)]">
					The people you deal with for this application, and how to reach them: the recruiter, the
					hiring manager, an interviewer.
				</p>
			{/if}

			{#if list.length > 0}
				<ul class="space-y-3">
					{#each list as person (person.id)}
						<li>
							{#if editing === person.id}
								{@render editor()}
							{:else}
								<div class="flex items-start gap-3">
									<div class="min-w-0 flex-1 space-y-1">
										<p class="text-sm">
											<span class="font-medium text-[var(--dash-text)]">{person.name}</span>
											{#if describe(person)}
												<span class="text-[var(--dash-text-secondary)]"> · {describe(person)}</span>
											{/if}
										</p>
										{#if person.email || person.phone || person.links.length > 0}
											<div
												class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--dash-text-secondary)]"
											>
												{#if person.email}
													<!-- eslint-disable svelte/no-navigation-without-resolve -->
													<a
														href="mailto:{person.email}"
														class="dash-link flex items-center gap-1.5"
													>
														<FontAwesomeIcon icon={faEnvelope} class="h-3 w-3" />
														{person.email}
													</a>
													<!-- eslint-enable svelte/no-navigation-without-resolve -->
												{/if}
												{#if person.phone}
													<!-- eslint-disable svelte/no-navigation-without-resolve -->
													<a
														href={telHref(person.phone)}
														class="dash-link flex items-center gap-1.5"
													>
														<FontAwesomeIcon icon={faPhone} class="h-3 w-3" />
														{person.phone}
													</a>
													<!-- eslint-enable svelte/no-navigation-without-resolve -->
												{/if}
												{#each person.links as link (link)}
													<ExternalLink href={link} class="dash-link flex items-center gap-1.5">
														<FontAwesomeIcon icon={faLink} class="h-3 w-3" />
														{linkLabel(link)}
													</ExternalLink>
												{/each}
											</div>
										{/if}
										{#if person.note}
											<p class="text-sm whitespace-pre-line text-[var(--dash-text-secondary)]">
												{person.note}
											</p>
										{/if}
										{#if person.elsewhere.length > 0}
											<!-- eslint-disable svelte/no-navigation-without-resolve -->
											<p class="flex flex-wrap gap-x-3 text-xs text-[var(--dash-text-muted)]">
												<span>Also on:</span>
												{#each person.elsewhere as other (other.id)}
													<span>
														<a
															href="/applications/{other.id}"
															class="underline hover:text-[var(--dash-primary)]"
														>
															{other.label}
														</a>{other.role
															? ` (${getContactRoleLabel(other.role).toLowerCase()})`
															: ''}
													</span>
												{/each}
											</p>
											<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{/if}
										{#if removing === person.id}
											<p class="text-xs text-[var(--dash-error)]">
												{person.elsewhere.length > 0
													? 'Take them off this application? They stay on the others.'
													: 'Take them off this application? Their details are deleted, since they are on no other.'}
												<button type="button" class="ml-1 underline" onclick={() => remove(person)}>
													Yes, take off
												</button>
												<button
													type="button"
													class="ml-1 text-[var(--dash-text-muted)] underline"
													onclick={() => (removing = null)}
												>
													Keep
												</button>
											</p>
										{/if}
									</div>
									<button
										type="button"
										onclick={() => startEdit(person)}
										disabled={busy}
										class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:opacity-50"
										title="Edit {person.name}"
										aria-label="Edit {person.name}"
									>
										<FontAwesomeIcon icon={faPen} class="h-3.5 w-3.5" />
									</button>
									<button
										type="button"
										onclick={() => remove(person)}
										disabled={busy}
										class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-error)] disabled:opacity-50"
										title="Take {person.name} off this application"
										aria-label="Take {person.name} off this application"
									>
										<FontAwesomeIcon icon={faXmark} class="h-3.5 w-3.5" />
									</button>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			{#if error}
				<p class="text-sm text-[var(--dash-error)]">{error}</p>
			{/if}

			{#if editing === 'new'}
				{@render editor()}
			{:else}
				<button
					type="button"
					onclick={() => startEdit('new')}
					class="flex items-center gap-1 text-sm text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
				>
					<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
					Add a person
				</button>
			{/if}
		</div>
	</Card>
</div>
