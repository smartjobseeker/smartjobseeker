<script lang="ts">
	// What an export's jobs will cost to match here, said before the file is
	// sent. Every job it brings is matched against the profile it lands in, and
	// where usage is counted each match takes from the plan, so a full list of a
	// few thousand jobs can take all of it.
	import { page } from '$app/state';

	interface Props {
		/** Jobs behind the file's applications, and the others it carries. */
		counts: { applied: number; other: number };
	}

	let { counts }: Props = $props();

	let leaveOut = $state(false);

	const matchCredits = $derived<number | null>(page.data.matchCredits ?? null);
	const balance = $derived(page.data.creditBalance);
	// What the plan and bought credits hold. One day may take less of it.
	const planLeft = $derived(
		balance ? Math.max(0, balance.allowance - balance.used) + balance.extra : null
	);
	const perDay = $derived<number>(balance?.dailyLimit ?? 0);
	const leftToday = $derived(
		balance && perDay > 0 ? Math.max(0, perDay - balance.usedToday) : Number.POSITIVE_INFINITY
	);
	// Nothing is available then, whatever the plan has left.
	const paused = $derived<boolean>(balance?.freePlanPause ?? false);

	const plural = (n: number, word: string) =>
		`${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

	const total = $derived(counts.applied + counts.other);
	const matched = $derived(counts.applied + (leaveOut ? 0 : counts.other));
	const cost = $derived(matchCredits == null ? null : matched * matchCredits);
	const overBalance = $derived(cost != null && planLeft != null && cost > planLeft);
	const overDay = $derived(cost != null && cost > leftToday);
	/** Of what is left, in percent: nobody is shown a number of credits. */
	const share = $derived(cost && planLeft ? Math.ceil((cost / planLeft) * 100) : 0);
</script>

{#if total > 0}
	<div
		class="space-y-2 rounded-lg border p-3 {overBalance
			? 'border-[var(--dash-warning-border)] bg-[var(--dash-warning-light)]'
			: 'border-[var(--dash-border)] bg-[var(--dash-bg)]'}"
	>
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
					Leave out the {plural(counts.other, 'job')} you didn't apply to
				</span>
			</label>
		{/if}
		<p
			class="text-xs {overBalance
				? 'text-[var(--dash-text)]'
				: 'text-[var(--dash-text-secondary)]'}"
		>
			{#if cost == null || planLeft == null}
				{plural(matched, 'job')} will be matched against this profile.
			{:else if overBalance}
				Matching {plural(matched, 'job')} takes more than you have left. It stops when that runs out,
				and the rest wait until {balance?.renews ? 'your plan starts again or ' : ''}you add extra
				usage.
			{:else}
				Matching {plural(matched, 'job')} takes up to about {share}% of what you have left.
				{#if paused}
					The free plan has used its AI for today, over all accounts together, so matching starts at
					00:00 UTC.
				{:else if overDay}
					One day can use only a part of it, so matching goes on after 00:00 UTC until they are
					done.
				{/if}
			{/if}
		</p>
	</div>
{/if}
