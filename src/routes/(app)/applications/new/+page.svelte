<script lang="ts">
	import type { ActionData } from './$types';
	import { resolve } from '$app/paths';
	import PastedJobForm from '../../components/PastedJobForm.svelte';

	let { form }: { form: ActionData } = $props();
</script>

<svelte:head>
	<title>New application — Smart Job Seeker</title>
</svelte:head>

<PastedJobForm
	title="New application"
	intro="Paste the whole job posting and we'll pull out the title, company, salary, skills and more. You get to check everything before it's saved."
	backHref={resolve('/(app)/applications/active')}
	backLabel="Applications"
	cancelHref={resolve('/(app)/applications/active')}
	submitLabel="Create application"
	submittingLabel="Creating…"
	error={form?.error ?? null}
/>
