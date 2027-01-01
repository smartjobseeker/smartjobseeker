<script lang="ts">
	let {
		checked = $bindable(false),
		disabled = false,
		label = '',
		description = '',
		onclick
	}: {
		checked: boolean;
		disabled?: boolean;
		label?: string;
		description?: string;
		/** Runs before it switches; `preventDefault()` keeps it as it was, to ask first. */
		onclick?: (event: MouseEvent) => void;
	} = $props();
</script>

<!-- The switch comes first: on the right it is far from its label in a wide card. -->
<label
	class="flex cursor-pointer items-start {disabled ? 'pointer-events-none opacity-50' : ''}"
	class:gap-3={label || description}
>
	<div class="relative shrink-0">
		<input type="checkbox" bind:checked {disabled} {onclick} class="peer sr-only" />
		<div
			class="h-6 w-11 rounded-full bg-[var(--dash-border)] transition-colors peer-checked:bg-[var(--dash-primary)]"
		></div>
		<div
			class="absolute top-[2px] left-[2px] h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5"
		></div>
	</div>
	{#if label || description}
		<div>
			{#if label}
				<span class="font-medium text-[var(--dash-text)]">{label}</span>
			{/if}
			{#if description}
				<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">{description}</p>
			{/if}
		</div>
	{/if}
</label>
