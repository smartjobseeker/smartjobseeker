/**
 * What a new import task searches for, worked out from what the account already
 * holds, so that picking a site is all it takes to make one. Every value can be
 * changed on the task's page.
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
	/** The profile has a task on this site: another one is for another search. */
	siteInUse: boolean;
	/** Keywords of the profile's tasks, newest first. */
	earlierKeywords: (string | null)[];
	profileTitle: string | null;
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

/** A title as something to type in a search box: "Backend Developer | Python" is its first part. */
function titleKeywords(title: string | null): string | null {
	return title?.split(/\s*[|•·,/]\s*|\s+[-–—]\s+/)[0].trim() || null;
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

	const keywords = input.siteInUse
		? null
		: input.earlierKeywords.map((term) => term?.trim()).find(Boolean) ||
			titleKeywords(input.profileTitle);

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
