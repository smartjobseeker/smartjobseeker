<script lang="ts">
	/**
	 * What `@fortawesome/svelte-fontawesome` gives the app: vite.config.ts and
	 * tsconfig.json send that import here.
	 *
	 * The library's own component works out an icon once, when it is first drawn,
	 * and ignores every change after that. A button's icon never became the
	 * spinner, and a class that depends on state stayed what it was. This one
	 * draws the same svg and follows its props. It takes only what the app uses,
	 * so anything else is a type error rather than a setting that does nothing.
	 */
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';

	let {
		icon,
		class: className = '',
		spin = false,
		size,
		title,
		style
	}: {
		icon: IconDefinition;
		class?: string;
		spin?: boolean;
		size?: string;
		/** Read out and shown on hover; without one the icon is decoration. */
		title?: string;
		style?: string;
	} = $props();

	const paths = $derived([icon.icon[4]].flat());
</script>

<svg
	data-prefix={icon.prefix}
	data-icon={icon.iconName}
	class={[
		'svg-inline--fa',
		`fa-${icon.iconName}`,
		spin && 'fa-spin',
		size && `fa-${size}`,
		className
	]}
	role="img"
	viewBox="0 0 {icon.icon[0]} {icon.icon[1]}"
	aria-hidden={title ? undefined : 'true'}
	{style}
>
	{#if title}<title>{title}</title>{/if}
	{#each paths as path (path)}<path fill="currentColor" d={path} />{/each}
</svg>
