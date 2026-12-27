<svelte:head>
	<title>Sign out - Smart Job Seeker</title>
</svelte:head>

<div
	class="flex min-h-dvh items-start justify-center bg-[var(--dash-bg)] px-4 pt-16 pb-12 transition-colors sm:items-center sm:px-6 sm:py-12 lg:px-8"
>
	<div class="w-full max-w-md space-y-6 text-center">
		<h2 class="text-2xl font-bold text-[var(--dash-text)]">Sign out?</h2>
		<form method="POST">
			<button
				type="submit"
				class="inline-flex justify-center rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				Sign out
			</button>
		</form>
	</div>
</div>
