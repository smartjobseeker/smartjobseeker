<script lang="ts">
	// The kinds of work someone doesn't want, as chips: type one and press Enter,
	// or click an example. The page saves the list; this only edits it.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPlus, faXmark } from '@fortawesome/free-solid-svg-icons';
	import {
		AVOID_WORK_EXAMPLES,
		cleanAvoidWork,
		MAX_AVOID_WORK,
		MAX_AVOID_WORK_CHARS
	} from '#lib/avoid-work.ts';

	let { kinds = $bindable() }: { kinds: string[] } = $props();

	let typed = $state('');
	const full = $derived(kinds.length >= MAX_AVOID_WORK);

	function add(text: string) {
		// A pasted "Sales, Defence" is two.
		const next = cleanAvoidWork([
			...kinds,
			...text.split(/[,;\n]/).map((kind) => kind.slice(0, MAX_AVOID_WORK_CHARS))
		]);
		kinds = next.slice(0, MAX_AVOID_WORK);
		typed = '';
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	{#each kinds as kind (kind)}
		<span
			class="flex items-center gap-2 rounded-full border border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 py-1.5 pr-2 pl-3 text-sm text-[var(--dash-primary)]"
		>
			{kind}
			<button
				type="button"
				onclick={() => (kinds = kinds.filter((other) => other !== kind))}
				class="flex h-4 w-4 items-center justify-center rounded-full transition-colors hover:text-[var(--dash-error)]"
				aria-label="Remove {kind}"
			>
				<FontAwesomeIcon icon={faXmark} class="h-3 w-3" />
			</button>
		</span>
	{/each}

	{#if !full}
		<input
			type="text"
			bind:value={typed}
			maxlength={MAX_AVOID_WORK_CHARS}
			aria-label="Add a kind of work you don't want"
			placeholder={kinds.length ? 'Add another' : 'Type one and press Enter'}
			class="w-52 rounded-full border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-1.5 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
			onkeydown={(event) => {
				// Enter also picks a word in an input method; that one is not ours.
				if ((event.key !== 'Enter' && event.key !== ',') || event.isComposing) return;
				event.preventDefault();
				add(typed);
			}}
			onblur={() => {
				if (typed.trim()) add(typed);
			}}
		/>
	{/if}
</div>

{#if kinds.length === 0}
	<div class="mt-3 flex flex-wrap gap-2">
		{#each AVOID_WORK_EXAMPLES as example (example)}
			<button
				type="button"
				onclick={() => add(example)}
				class="flex items-center gap-1.5 rounded-full border border-dashed border-[var(--dash-border)] px-3 py-1 text-sm text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-text-muted)]"
			>
				<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" />
				{example}
			</button>
		{/each}
	</div>
{/if}
