<script lang="ts">
	/**
	 * The "Files & code" tab, for either kind of project.
	 *
	 * `ProjectDocuments` was already kind-agnostic; what was duplicated was
	 * everything around it — the heading, the explanation of what happens to an
	 * upload, and where in the page it sat. The two pages had drifted: a side
	 * project kept it in a card of its own while a role project had it under a
	 * label inside an accordion row, so the same feature was described twice, in
	 * two voices, in two places. It is described here.
	 *
	 * It lives beside `ProjectDocuments` rather than in `#lib` because that is
	 * where `ProjectDocuments` and `ConfirmModal` already are, and a `#lib`
	 * component reaching back into `routes/` to import them would invert the one
	 * direction those imports have always run.
	 */
	import type { ResolvedPathname } from '$app/types';
	import InfoTip from '#lib/components/InfoTip.svelte';
	import ProjectDocuments from './ProjectDocuments.svelte';

	interface DocRow {
		id: number;
		kind: string;
		title: string | null;
		original_filename: string | null;
		status: string;
		summary: string | null;
		keywords: unknown;
		skipped: unknown;
		file_count: number;
		total_bytes: number;
		file_id?: string | null;
		file?: { filesize: number | null } | null;
	}

	let {
		profileId,
		workExperienceProjectId = null,
		sideProjectId = null,
		repoUrl = null,
		documents,
		screenshotsHref
	}: {
		profileId: number;
		workExperienceProjectId?: number | null;
		sideProjectId?: number | null;
		/** Enables the repo scan. Both project kinds carry one. */
		repoUrl?: string | null;
		documents: DocRow[];
		/**
		 * The Screenshots card on the project's Where it shows tab. Images uploaded here
		 * stay private, so the text points to the place that puts one on the site.
		 */
		screenshotsHref: ResolvedPathname;
	} = $props();
</script>

<div>
	<div class="mb-4 flex items-center gap-2">
		<h2 class="text-lg font-semibold text-[var(--dash-text)]">Files & source code</h2>
		<InfoTip label="About files and source code">
			<p>
				Anything that describes this project: its source, its docs, an image, or a note you write
				yourself. We extract the text and summarize it into reference notes we can cite when a job
				matches, and the Details tab can propose a description, an outcome and technologies from it.
			</p>
			<p>
				Original files aren't stored and secrets are redacted. Images are kept as they are, private
				to you, for your own record of the work. For pictures on your portfolio site, use
				<a href={screenshotsHref} class="text-[var(--dash-primary)] hover:underline">Screenshots</a>
				on the Where it shows tab.
			</p>
		</InfoTip>
	</div>
	<ProjectDocuments {profileId} {workExperienceProjectId} {sideProjectId} {repoUrl} {documents} />
</div>
