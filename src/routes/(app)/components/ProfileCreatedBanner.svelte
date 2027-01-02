<script lang="ts">
	// Where a new profile lands: that it is there, and the page its owner was on
	// the way to before they had an account (lib/server/auth/wanted-page.ts).
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowRight, faCheckCircle, faTimes } from '@fortawesome/free-solid-svg-icons';

	interface Props {
		wantedPage: { href: string; title: string | null } | null;
		onClose: () => void;
	}

	let { wantedPage, onClose }: Props = $props();
</script>

<div
	class="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 dark:border-green-800 dark:bg-green-950/30"
>
	<FontAwesomeIcon
		icon={faCheckCircle}
		class="mt-0.5 h-5 w-5 flex-shrink-0 text-green-600 dark:text-green-400"
	/>
	<div class="min-w-0 flex-1">
		<p class="text-sm font-medium text-green-800 dark:text-green-200">
			Profile created successfully!
		</p>
		<p class="mt-1 text-sm text-green-700 dark:text-green-300">
			You can review and add more details on the
			<a
				href={resolve('profile/edit')}
				class="font-medium underline hover:text-green-900 dark:hover:text-green-100"
			>
				profile data page
			</a>.
		</p>
		{#if wantedPage}
			<!-- A path the visitor clicked before they had an account, checked
			     by safeRedirectPath: a runtime string, not a route id. -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={wantedPage.href}
				class="mt-3 inline-flex items-center gap-2 rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 dark:bg-green-700 dark:hover:bg-green-600"
			>
				{wantedPage.title ? `Continue to ${wantedPage.title}` : 'Continue to the page you opened'}
				<FontAwesomeIcon icon={faArrowRight} class="h-3 w-3" />
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
	</div>
	<button
		type="button"
		onclick={onClose}
		aria-label="Close"
		class="flex-shrink-0 text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
	>
		<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
	</button>
</div>
