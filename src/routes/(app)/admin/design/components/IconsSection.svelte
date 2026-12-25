<script lang="ts">
	// Icons: every icon the dashboard uses, by group.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import Card from '../../../components/Card.svelte';
	import { iconGroups } from './icon-groups';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Icons</h2>
	<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
		FontAwesome 6.7 — all icons currently used in the dashboard.
	</p>
	<div class="space-y-3">
		{#each iconGroups as group (group.label)}
			<Card padding="responsive">
				<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">{group.label}</h3>
				<div class="flex flex-wrap gap-1.5">
					{#each group.icons as { name, icon } (name)}
						<div
							class="group relative flex h-14 w-14 cursor-default flex-col items-center justify-center rounded-lg transition-colors hover:bg-[var(--dash-bg)]"
							title={name}
						>
							<FontAwesomeIcon {icon} class="h-5 w-5 text-[var(--dash-text-secondary)]" />
							<span
								class="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 text-[9px] whitespace-nowrap text-[var(--dash-text-muted)] opacity-0 transition-opacity group-hover:opacity-100"
							>
								{name.replace('fa', '')}
							</span>
						</div>
					{/each}
				</div>
			</Card>
		{/each}
	</div>
</section>
