<script lang="ts">
	// What an export archive's jobs will cost to match here, said before the
	// archive is sent. Every job it brings is matched against the profile it
	// lands in, and on an instance that counts credits each match is charged,
	// so a full list of a few thousand jobs can spend a year's allowance. The
	// archive is opened in the browser for its counts: the restore is a plain
	// form post, and a round trip to ask first would lose the chosen file.
	import { page } from '$app/state';

	interface Props {
		file: File;
	}

	let { file }: Props = $props();

	/** Jobs behind the archive's applications, and the others it carries. */
	let counts = $state<{ applied: number; other: number } | null>(null);
	let leaveOut = $state(false);

	const matchCredits = $derived<number | null>(page.data.matchCredits ?? null);
	const available = $derived<number | null>(page.data.creditBalance?.available ?? null);

	$effect(() => {
		const chosen = file;
		counts = null;
		leaveOut = false;
		countJobs(chosen).then((found) => {
			if (chosen === file) counts = found;
		});
	});

	/** Null when the archive cannot be read here; the server says why on restore. */
	async function countJobs(zipFile: File): Promise<{ applied: number; other: number } | null> {
		try {
			const { default: JSZip } = await import('jszip');
			const zip = await JSZip.loadAsync(zipFile);
			const text = await zip.file('data.json')?.async('string');
			if (!text) return null;
			const data = JSON.parse(text);
			return {
				applied: Array.isArray(data?.applications) ? data.applications.length : 0,
				other: Array.isArray(data?.jobs) ? data.jobs.length : 0
			};
		} catch {
			return null;
		}
	}

	const plural = (n: number, word: string) =>
		`${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

	const total = $derived(counts ? counts.applied + counts.other : 0);
	const matched = $derived(counts ? counts.applied + (leaveOut ? 0 : counts.other) : 0);
	const cost = $derived(matchCredits == null ? null : matched * matchCredits);
	const overBalance = $derived(cost != null && available != null && cost > available);

	const summary = $derived.by(() => {
		if (!counts) return '';
		const parts = [];
		if (counts.applied > 0) parts.push(`${plural(counts.applied, 'job')} you applied to`);
		if (counts.other > 0) parts.push(`${plural(counts.other, 'other job')}`);
		return `This archive brings ${parts.join(' and ')}. Each job you import is matched against this profile`;
	});
</script>

{#if counts && total > 0}
	<div
		class="space-y-2 rounded-lg border p-3 {overBalance
			? 'border-amber-200 bg-amber-50'
			: 'border-[var(--dash-border)] bg-[var(--dash-card)]'}"
	>
		<p class="text-xs {overBalance ? 'text-amber-800' : 'text-[var(--dash-text-secondary)]'}">
			{#if cost == null}
				{summary}, which takes a while for many.
			{:else}
				{summary}. Matching uses about {matchCredits} credits a job, so up to about
				{cost.toLocaleString('en-US')} credits for {matched === total
					? 'all of them'
					: `these ${matched.toLocaleString('en-US')}`}.
				{#if available != null}
					You have {available.toLocaleString('en-US')} credits left.
				{/if}
				{#if overBalance}
					Matching stops when they run out, and the rest wait until your plan renews or you add
					credits on the Plan & Usage page.
				{/if}
			{/if}
		</p>

		{#if counts.other > 0}
			<label class="flex cursor-pointer items-start gap-2">
				<input
					type="checkbox"
					name="jobs"
					value="applied"
					bind:checked={leaveOut}
					class="mt-0.5 h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
				/>
				<span class="text-sm text-[var(--dash-text)]">
					Leave out the {plural(counts.other, 'job')} you did not apply to
					<span class="block text-xs text-[var(--dash-text-secondary)]">
						Only the jobs behind your applications are imported and matched
					</span>
				</span>
			</label>
		{/if}
	</div>
{/if}
