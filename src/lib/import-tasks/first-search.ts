/**
 * What a new import task searches for, worked out from what the account already
 * holds: the add form starts with these keywords, and the places and filters come
 * with them. Every value can be changed on the task's page.
 *
 * Hours, employment type and experience level are not here: the match settings
 * hold those for every job whatever its task says.
 */
import type { PreferredPlace } from '#lib/data/places.ts';

export interface FirstSearchInput {
	/** Searches the career-site corpus instead of a site in a browser. */
	isFeed: boolean;
	/** The site has a search form to fill in. A feed always takes a search. */
	searchable: boolean;
	/** The keywords that were typed, or the usual ones of the profile's tasks. */
	keywords: string | null;
	profileTitle: string | null;
	/** A site the user adds by its address, so one we know nothing of. */
	newSite: boolean;
	/** The names of the profile's skills. */
	skills: string[];
	/** From the match settings: "Remote", "Hybrid", "On-site". */
	workLocation: string[];
	remoteOnly: boolean;
	places: PreferredPlace[];
}

export interface FirstSearch {
	/** Null with nothing to go on: the task's page asks for them. */
	keywords: string | null;
	places: PreferredPlace[] | null;
	remoteAnywhere: boolean;
	filters: Record<string, string[]>;
}

const WORK_LOCATION_KEYS: Record<string, string> = {
	Remote: 'remote',
	Hybrid: 'hybrid',
	'On-site': 'onsite'
};

/** A title as something to type in a search box: "Backend Developer | Python" is its
 *  first part. A "," or a "/" inside words belongs to it: "VP, Engineering", "UI/UX Designer". */
function titleKeywords(title: string | null): string | null {
	return title?.split(/\s*[|•·]\s*|\s+[-–—/]\s+/)[0].trim() || null;
}

/**
 * The skill that comes first in the keywords: "full-stack developer Python
 * React" is "Python". A site somebody adds is often a small one, where a whole
 * line of keywords finds next to nothing.
 */
function firstSkillIn(keywords: string, skills: string[]): string | null {
	const line = keywords.toLowerCase();
	// "Python-Entwickler" is about Python; "Go-to-Market" and "C-level" are not
	// about Go and C.
	const isWord = (char: string | undefined, name: string) =>
		!!char && (name.length > 2 ? /[\p{L}\p{N}+#]/u : /[\p{L}\p{N}+#-]/u).test(char);
	let first: { at: number; name: string } | null = null;
	for (const skill of skills) {
		const name = skill.trim();
		if (!name) continue;
		let at = line.indexOf(name.toLowerCase());
		while (at !== -1 && (isWord(line[at - 1], name) || isWord(line[at + name.length], name))) {
			at = line.indexOf(name.toLowerCase(), at + 1);
		}
		if (at === -1) continue;
		// "React Native" over "React", which starts at the same place.
		if (!first || at < first.at || (at === first.at && name.length > first.name.length)) {
			first = { at, name };
		}
	}
	return first?.name ?? null;
}

/**
 * The keywords to start a new search with, from those of the profile's tasks,
 * newest first: the ones used most, and of those the longest. One word is only
 * taken when there is nothing longer. It suits a small site, and on a large one
 * "python" finds every posting that mentions it somewhere.
 */
export function usualKeywords(terms: (string | null)[]): string | null {
	const used = new Map<string, { term: string; times: number; words: number }>();
	for (const raw of terms) {
		const term = raw?.trim();
		if (!term) continue;
		const key = term.toLowerCase();
		const seen = used.get(key);
		if (seen) seen.times++;
		else used.set(key, { term, times: 1, words: term.split(/\s+/).length });
	}
	const all = [...used.values()];
	const longer = all.filter((one) => one.words > 1);
	// Stable, so the newest stays first among equals.
	const [best] = (longer.length ? longer : all).sort(
		(a, b) => b.times - a.times || b.words - a.words
	);
	return best?.term ?? null;
}

export function firstSearch(input: FirstSearchInput): FirstSearch {
	if (!input.searchable && !input.isFeed) {
		return {
			keywords: null,
			places: null,
			remoteAnywhere: false,
			filters: {}
		};
	}

	const usual = input.keywords?.trim() || titleKeywords(input.profileTitle);
	const keywords = (input.newSite && usual && firstSkillIn(usual, input.skills)) || usual;

	const modes = input.remoteOnly
		? ['remote']
		: input.workLocation.map((label) => WORK_LOCATION_KEYS[label]).filter(Boolean);
	// All of them is no filter at all.
	const anyMode = modes.length === Object.keys(WORK_LOCATION_KEYS).length;
	const onlyRemote = modes.length === 1 && modes[0] === 'remote';

	// A site has one location box, and a place in it would keep out remote jobs
	// from elsewhere.
	const places = input.isFeed ? input.places : onlyRemote ? [] : input.places.slice(0, 1);

	return {
		keywords: keywords || null,
		places: places.length > 0 ? places : null,
		remoteAnywhere: input.isFeed && places.length > 0 && modes.includes('remote'),
		filters: modes.length > 0 && !anyMode ? { work_location: modes } : {}
	};
}
