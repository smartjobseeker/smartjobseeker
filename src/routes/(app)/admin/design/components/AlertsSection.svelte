<script lang="ts">
	// Alerts / Status Messages: info, success, warning and error.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheckCircle,
		faCircle,
		faExclamationTriangle,
		faTimesCircle
	} from '@fortawesome/free-solid-svg-icons';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Alerts</h2>
	<div class="space-y-3">
		<div class="rounded-lg border border-[var(--dash-info)]/20 bg-[var(--dash-info-light)] p-3">
			<div class="flex items-center gap-2">
				<FontAwesomeIcon icon={faCircle} class="h-3 w-3 text-[var(--dash-info)]" />
				<span class="text-sm text-[var(--dash-info)]">Info message — general information</span>
			</div>
		</div>
		<div
			class="rounded-lg border border-[var(--dash-success)]/20 bg-[var(--dash-success-light)] p-3"
		>
			<div class="flex items-center gap-2">
				<FontAwesomeIcon icon={faCheckCircle} class="h-3.5 w-3.5 text-[var(--dash-success)]" />
				<span class="text-sm text-[var(--dash-success)]">Success — operation completed</span>
			</div>
		</div>
		<div
			class="rounded-lg border border-[var(--dash-warning)]/20 bg-[var(--dash-warning-light)] p-3"
		>
			<div class="flex items-center gap-2">
				<FontAwesomeIcon
					icon={faExclamationTriangle}
					class="h-3.5 w-3.5 text-[var(--dash-warning)]"
				/>
				<span class="text-sm text-[var(--dash-warning)]">
					Warning — something needs attention
				</span>
			</div>
		</div>
		<div class="rounded-lg border border-[var(--dash-error)]/20 bg-[var(--dash-error-light)] p-3">
			<div class="flex items-center gap-2">
				<FontAwesomeIcon icon={faTimesCircle} class="h-3.5 w-3.5 text-[var(--dash-error)]" />
				<span class="text-sm text-[var(--dash-error)]">Error — something went wrong</span>
			</div>
		</div>
	</div>
</section>
