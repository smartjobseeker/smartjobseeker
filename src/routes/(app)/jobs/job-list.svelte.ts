/**
 * The jobs loaded into the list so far, with their matches and marks. The first page
 * comes from the server's load, the next ones are fetched as the list is scrolled.
 *
 * Call it while a component sets up: it owns an effect.
 */
import type { PreferencePart } from '#lib/preference-fit.ts';
import { adjacentFor, provenanceFor } from '#lib/match-provenance.ts';
import { payBadge } from '#lib/salary/pay-fit.ts';
import type { PageData } from './$types';

export function jobList(data: () => PageData, buildUrl: () => string) {
	const filters = $derived(data().filters);

	// Infinite scroll: jobs + matches accumulate across pages. They reset when
	// the server load returns a fresh first page (filters/sort changed) and grow
	// as loadMore() appends. Plain objects so Svelte 5 tracks property access.
	let jobs = $state<PageData['jobs']>([]);
	let matchesByJobId = $state<PageData['matchesByJobId']>({});
	let savedJobIds = $state<Record<number, boolean>>({});
	let rejectedJobIds = $state<Record<number, boolean>>({});
	let foundForYouJobIds = $state<Record<number, boolean>>({});
	let hasMore = $state(false);
	let loadingMore = $state(false);

	// Reset the accumulator whenever fresh server data arrives. Reads only
	// data.* so appends (which mutate the locals) don't retrigger it.
	$effect(() => {
		jobs = [...data().jobs];
		matchesByJobId = { ...data().matchesByJobId };
		savedJobIds = Object.fromEntries(data().savedJobIds.map((id: number) => [id, true]));
		rejectedJobIds = Object.fromEntries(data().rejectedJobIds.map((id: number) => [id, true]));
		foundForYouJobIds = Object.fromEntries(
			data().foundForYouJobIds.map((id: number) => [id, true])
		);
		hasMore = data().offset + data().jobs.length < data().totalCount;
	});

	/**
	 * Whether a loaded job is still in the list on the server. One marked Not
	 * interested here stays in place, greyed, until the list is loaded again, but
	 * the server already leaves it out.
	 */
	function stillListed(jobId: number): boolean {
		if (!filters.status) return !isRejected(jobId);
		const marks = filters.status.split(',');
		return (
			(marks.includes('saved') && isSaved(jobId)) ||
			(marks.includes('rejected') && isRejected(jobId))
		);
	}

	async function loadMore() {
		if (loadingMore || !hasMore) return;
		loadingMore = true;
		try {
			// Counted in jobs rather than pages: after marking three, the next page
			// would start three too far and those jobs would never show.
			const offset = data().offset + jobs.filter((j) => stillListed(j.id)).length;
			const res = await fetch(`/jobs/list${buildUrl()}&offset=${offset}`);
			if (!res.ok) return;
			const more = await res.json();
			// A mark still being saved shifts the list by one, so a job can come
			// twice, and the list is keyed by job.
			// Built and read in one go, so there is nothing for a reactive copy to track.
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			const loaded = new Set(jobs.map((j) => j.id));
			jobs = [...jobs, ...more.jobs.filter((j: { id: number }) => !loaded.has(j.id))];
			matchesByJobId = { ...matchesByJobId, ...more.matchesByJobId };
			for (const id of more.savedJobIds as number[]) savedJobIds[id] = true;
			for (const id of more.rejectedJobIds as number[]) {
				rejectedJobIds[id] = true;
			}
			for (const id of (more.foundForYouJobIds ?? []) as number[]) foundForYouJobIds[id] = true;
			hasMore = more.hasMore;
		} catch {
			// swallow — scrolling again retries
		} finally {
			loadingMore = false;
		}
	}

	// Sentinel action: trigger loadMore as the bottom comes into view.
	function infiniteScroll(node: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0].isIntersecting) loadMore();
			},
			{ rootMargin: '600px' }
		);
		observer.observe(node);
		return { destroy: () => observer.disconnect() };
	}

	function isSaved(jobId: number): boolean {
		return savedJobIds[jobId] === true;
	}

	function isRejected(jobId: number): boolean {
		return rejectedJobIds[jobId] === true;
	}

	function toggleSaved(jobId: number, save: boolean) {
		if (save) {
			savedJobIds[jobId] = true;
			// Also unreject if it was rejected
			delete rejectedJobIds[jobId];
		} else {
			delete savedJobIds[jobId];
		}
	}

	function toggleRejected(jobId: number, rejected: boolean) {
		if (rejected) {
			rejectedJobIds[jobId] = true;
			// Also unsave if it was saved
			delete savedJobIds[jobId];
		} else {
			delete rejectedJobIds[jobId];
		}
	}

	function getMatch(jobId: number) {
		const m = matchesByJobId[jobId];
		if (!m || m.score === 0) return null;
		return {
			pay: payBadge(m.pay_ratio, m.pay_ask, data().pay.tolerancePct),
			id: m.id,
			score: m.score,
			total_score: m.total_score as number,
			preference_fit: m.preference_fit as number | null,
			preference_parts: m.preference_parts as PreferencePart[] | null,
			skill_match_percentage: m.skill_match_percentage,
			matched_skills: m.matched_skills as string[] | null,
			matched_skill_details: m.matched_skill_details,
			adjacent_skills: m.adjacent_skills,
			match_summary: m.match_summary as string | null,
			requirement_misses: m.requirement_misses
		};
	}

	function isMatched(jobId: number): boolean {
		const m = matchesByJobId[jobId];
		return !!m;
	}

	const profileSkillLevels = $derived(data().profileSkillLevels);

	function getSkillVia(jobId: number, skill: string) {
		return provenanceFor(matchesByJobId[jobId]?.matched_skill_details, skill);
	}

	function getRelatedFrom(jobId: number, skill: string) {
		return adjacentFor(matchesByJobId[jobId]?.adjacent_skills, skill);
	}

	function getSkillMatchStrength(jobId: number, skill: string): 'strong' | 'weak' | null {
		const match = getMatch(jobId);
		if (!match?.matched_skills) return null;
		if (!match.matched_skills.includes(skill)) return null;
		const level = profileSkillLevels[skill.toLowerCase()];
		if (level === 'weak') return 'weak';
		return 'strong';
	}

	return {
		get jobs() {
			return jobs;
		},
		get hasMore() {
			return hasMore;
		},
		get loadingMore() {
			return loadingMore;
		},
		get profileSkillLevels() {
			return profileSkillLevels;
		},
		infiniteScroll,
		isSaved,
		isRejected,
		isFoundForYou: (jobId: number) => foundForYouJobIds[jobId] === true,
		toggleSaved,
		toggleRejected,
		getMatch,
		isMatched,
		getSkillVia,
		getRelatedFrom,
		getSkillMatchStrength
	};
}

export type JobList = ReturnType<typeof jobList>;
