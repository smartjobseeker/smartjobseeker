<script lang="ts">
	// Cloudflare's check that a person fills in this form. It puts its token in
	// the form it stands in as `cf-turnstile-response`, and in `token`. The server
	// is what asks for it (server/auth/turnstile.ts).
	import { onMount } from 'svelte';

	interface Turnstile {
		render: (el: HTMLElement, options: Record<string, unknown>) => string;
		reset: (id?: string) => void;
	}

	let { siteKey, token = $bindable('') }: { siteKey: string; token?: string } = $props();

	let container: HTMLElement | undefined = $state();
	let widget: string | undefined;

	const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

	/** For after a failed submit: a token is good once. */
	export function reset() {
		token = '';
		turnstile()?.reset(widget);
	}

	onMount(() => {
		const render = () => {
			if (!container) return;
			widget = turnstile()?.render(container, {
				sitekey: siteKey,
				callback: (given: string) => (token = given),
				'error-callback': () => (token = ''),
				'expired-callback': () => (token = '')
			});
		};
		if (turnstile()) {
			render();
			return;
		}
		const script = document.createElement('script');
		script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
		script.async = true;
		script.defer = true;
		script.onload = render;
		document.head.appendChild(script);
	});
</script>

<div class="flex justify-center" bind:this={container}></div>
