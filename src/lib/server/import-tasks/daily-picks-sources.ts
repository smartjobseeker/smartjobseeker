/**
 * Where the daily jobs come from, for their page: the remote job boards by
 * name, and the companies whose career sites are read, which can be searched.
 *
 * The openings are counted, not taken from `ats_boards.posting_count`: that
 * counts an opening once for every office it is listed under. Counting reads
 * every posting (a third of a second), and the sweep changes them once a night,
 * so the answer is kept for an hour.
 */
import { max } from 'drizzle-orm';
import { dbDirect as db, and, count, eq, inArray, isNull } from '#lib/server/db/index.ts';
import { ats_boards, ats_postings, job_platforms } from '#lib/server/db/schema.ts';
import {
	atsCareersUrl,
	CAREER_SITE_SYSTEMS,
	excludedBoard
} from '#lib/job-platforms/ats-boards.ts';

export interface JobSource {
	id: number;
	name: string;
	url: string | null;
	openings: number;
}

export interface JobSources {
	boards: (JobSource & { platformId: number | null })[];
	/** Of companies, the most openings first. */
	careerSites: (JobSource & { slug: string })[];
}

const KEEP_MS = 3_600_000;
let kept: { at: number; sources: Promise<JobSources> } | null = null;

/** The sources as of at most an hour ago. */
export function jobSources(now = Date.now()): Promise<JobSources> {
	if (kept && now - kept.at < KEEP_MS) return kept.sources;
	const sources = readSources();
	kept = { at: now, sources };
	// A failure is not worth keeping.
	sources.catch(() => {
		if (kept?.sources === sources) kept = null;
	});
	return sources;
}

async function readSources(): Promise<JobSources> {
	const [rows, platforms] = await Promise.all([
		db
			.select({
				id: ats_boards.id,
				provider: ats_boards.provider,
				slug: ats_boards.slug,
				company: ats_boards.company_name,
				// Two of the systems don't say what the company is called; its openings may.
				named: max(ats_postings.company_name),
				openings: count(ats_postings.id)
			})
			.from(ats_boards)
			.leftJoin(
				ats_postings,
				and(eq(ats_postings.board_id, ats_boards.id), isNull(ats_postings.closed_at))
			)
			// Not the boards that are gone or closed their feed.
			.where(inArray(ats_boards.status, ['live', 'throttled']))
			.groupBy(ats_boards.id),
		db
			.select({ key: job_platforms.key, id: job_platforms.id, name: job_platforms.name })
			.from(job_platforms)
	]);
	rows.sort((a, b) => b.openings - a.openings || a.id - b.id);

	const platformOf = new Map(platforms.map((platform) => [platform.key, platform]));
	const systems: readonly string[] = CAREER_SITE_SYSTEMS;
	const sources: JobSources = { boards: [], careerSites: [] };
	for (const { id, provider, slug, company, named, openings } of rows) {
		const url = atsCareersUrl(provider, slug);
		if (systems.includes(provider)) {
			if (excludedBoard(provider, slug)) continue;
			const name = company?.trim() || named?.trim() || slug;
			sources.careerSites.push({ id, name, slug, url, openings });
		} else {
			const platform = platformOf.get(provider);
			const name = platform?.name ?? company ?? slug;
			sources.boards.push({ id, name, url, openings, platformId: platform?.id ?? null });
		}
	}
	return sources;
}

const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** By the company's name or its address, whatever the spaces: "Akash Network" is `akashnetwork`. */
export function findSites<T extends { name: string; slug: string }>(
	sites: T[],
	search: string
): T[] {
	const typed = search.trim().toLowerCase();
	const wanted = bare(search);
	if (!typed) return sites;
	return sites.filter(({ name, slug }) =>
		wanted
			? bare(name).includes(wanted) || bare(slug).includes(wanted)
			: name.toLowerCase().includes(typed)
	);
}
