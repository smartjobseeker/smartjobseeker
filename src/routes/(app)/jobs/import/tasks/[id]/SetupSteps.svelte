<script lang="ts">
	// What is left to do before the task runs well: what stops it from running, and
	// signing in to the site, which a run would otherwise stop for.
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faDesktop,
		faExclamationTriangle,
		faRightToBracket
	} from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { ImportTaskBlocker } from '#lib/import-tasks/readiness.ts';
	import type { SignInStep } from '#lib/import-tasks/sign-in.ts';
	import Card from '../../../../components/Card.svelte';
	import ImportTaskBlockerList from '../../components/ImportTaskBlockerList.svelte';

	let {
		blockers,
		signIn,
		signInCopy,
		platformName,
		signInOpened,
		isOpeningBrowser,
		desktopApp = false,
		deviceSet = true,
		onChooseDevice = null,
		onSignIn,
		belowSignIn
	}: {
		blockers: ImportTaskBlocker[];
		signIn: SignInStep;
		signInCopy: { title: string; detail: string };
		platformName: string | null;
		signInOpened: boolean;
		isOpeningBrowser: boolean;
		/** The device runs the desktop app, whose browser only opens from the app itself. */
		desktopApp?: boolean;
		/** Whether the task names a device. */
		deviceSet?: boolean;
		/** Goes to the task's device setting. Null when there is nothing to choose. */
		onChooseDevice?: (() => void) | null;
		onSignIn: () => void;
		/** What came of pressing it, when the browser did not open. */
		belowSignIn?: Snippet;
	} = $props();

	const needsDevice = $derived(blockers.some((blocker) => blocker.key === 'device'));
</script>

{#if blockers.length > 0}
	<Card padding="lg">
		<div class="flex items-start gap-3">
			<div
				class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dash-warning-light)]"
			>
				<FontAwesomeIcon icon={faExclamationTriangle} class="h-4 w-4 text-[var(--dash-warning)]" />
			</div>
			<div class="min-w-0 space-y-3">
				<p class="font-medium text-[var(--dash-text)]">Finish setup to run this import</p>
				<ImportTaskBlockerList {blockers} />
				{#if needsDevice}
					{#if onChooseDevice}
						<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
							<button
								type="button"
								onclick={onChooseDevice}
								class="inline-flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
							>
								<FontAwesomeIcon icon={faDesktop} class="h-4 w-4" />
								{deviceSet ? 'Choose another device' : 'Choose a shared device'}
							</button>
							<a
								href={resolve('/(app)/jobs/import/devices')}
								class="text-sm text-[var(--dash-primary)] hover:underline"
							>
								Your devices
							</a>
						</div>
					{:else}
						<a
							href={resolve('/(app)/jobs/import/devices')}
							class="inline-flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
						>
							<FontAwesomeIcon icon={faDesktop} class="h-4 w-4" />
							Connect a device
						</a>
					{/if}
					{#if signIn}
						<p class="text-sm text-[var(--dash-text-secondary)]">
							After that, you can sign in to {platformName ?? 'the site'} here, before the import runs.
						</p>
					{/if}
				{/if}
			</div>
		</div>
	</Card>
{:else if signIn === 'now'}
	<Card padding="lg">
		<div class="flex items-start gap-3">
			<div
				class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary-light)]"
			>
				<FontAwesomeIcon icon={faRightToBracket} class="h-4 w-4 text-[var(--dash-primary)]" />
			</div>
			<div class="min-w-0 space-y-3">
				<div>
					<p class="font-medium text-[var(--dash-text)]">{signInCopy.title}</p>
					<p class="text-sm text-[var(--dash-text-secondary)]">{signInCopy.detail}</p>
				</div>
				{#if !desktopApp}
					<button
						type="button"
						onclick={onSignIn}
						disabled={isOpeningBrowser}
						class="flex items-center gap-2 rounded-lg px-4 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 {signInOpened
							? 'border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'
							: 'bg-[var(--dash-primary)] text-white hover:bg-[var(--dash-primary-hover)]'}"
					>
						{#if isOpeningBrowser}
							<Spinner size="w-4 h-4" />
							Opening...
						{:else}
							<FontAwesomeIcon icon={faRightToBracket} class="h-4 w-4" />
							{signInOpened ? 'Open the sign-in page again' : 'Sign in now'}
						{/if}
					</button>
					{@render belowSignIn?.()}
				{/if}
			</div>
		</div>
	</Card>
{/if}
