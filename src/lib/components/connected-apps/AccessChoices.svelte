<script lang="ts">
	/*
	 * What an app may do and what it may see: the two choices behind every
	 * connected app, asked when a key is made and when an app signs in. One
	 * component, so the two places cannot come to describe them differently.
	 */

	/**
	 * What each scope means, in the terms someone deciding actually needs.
	 *
	 * Written as consequences rather than as permissions. "propose" is the
	 * default and is described first as what it prevents, because the reason to
	 * pick it is what it stops rather than what it allows.
	 */
	const SCOPES = [
		{
			value: 'read',
			label: 'Read only',
			blurb: 'It can see your profile. It cannot change anything at all.'
		},
		{
			value: 'propose',
			label: 'Ask before changing (recommended)',
			blurb:
				'It can see your profile and ask for changes. Nothing is written until you say yes in Smart Job Seeker.'
		},
		{
			value: 'write',
			label: 'Add things directly',
			blurb:
				'It can add new entries, fill in blanks, attach files, move an application to its next ' +
				'stage and pause an import task without asking. Rewriting anything you wrote, and hiding entries, still needs your approval. ' +
				'That never changes.'
		}
	];

	/**
	 * The second decision, and the one that is easy to get wrong by not being
	 * asked. Everything under "your own record" was written by you or by this
	 * app; the documents half is what other people sent you, and an app that can
	 * read those is an app you are trusting with your correspondence.
	 */
	const READ_SCOPES = [
		{
			value: 'record',
			label: 'Your own record (recommended)',
			blurb:
				'Your profile, your jobs, your applications and their history, and the texts you ' +
				'wrote yourself — cover letters, answers, stories, cheat sheets. Including what ' +
				'each entry is called, but not what it says.'
		},
		{
			value: 'documents',
			label: 'Everything you have collected',
			blurb:
				'Also the text of what you attached and were sent: interview transcripts, recruiter ' +
				'emails, offers, uploaded documents. Give this only to an app you would forward ' +
				'those to.'
		}
	];
</script>

<fieldset class="space-y-2">
	<legend class="text-sm text-[var(--dash-text-secondary)]">What may it do?</legend>
	{#each SCOPES as scope (scope.value)}
		<label class="flex gap-3 rounded-md border border-[var(--dash-border)] p-3">
			<input
				type="radio"
				name="scope"
				value={scope.value}
				checked={scope.value === 'propose'}
				class="mt-1"
			/>
			<span>
				<span class="block font-medium">{scope.label}</span>
				<span class="block text-sm text-[var(--dash-text-secondary)]">{scope.blurb}</span>
			</span>
		</label>
	{/each}
</fieldset>

<fieldset class="space-y-2">
	<legend class="text-sm text-[var(--dash-text-secondary)]">What may it see?</legend>
	{#each READ_SCOPES as readScope (readScope.value)}
		<label class="flex gap-3 rounded-md border border-[var(--dash-border)] p-3">
			<input
				type="radio"
				name="read_scope"
				value={readScope.value}
				checked={readScope.value === 'record'}
				class="mt-1"
			/>
			<span>
				<span class="block font-medium">{readScope.label}</span>
				<span class="block text-sm text-[var(--dash-text-secondary)]">{readScope.blurb}</span>
			</span>
		</label>
	{/each}
</fieldset>
