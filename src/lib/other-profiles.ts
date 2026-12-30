/**
 * The applicant's profiles elsewhere, beyond LinkedIn and GitHub, which have
 * columns of their own: any site, under the name the applicant gives it.
 *
 * We keep no list of sites. A name is suggested from the address, and the icon
 * is the site's own (`/api/site-logo/<host>`).
 */

export const PROFILE_DOCUMENTS = ['resume', 'cv'] as const;
export type ProfileDocument = (typeof PROFILE_DOCUMENTS)[number];

/**
 * Where a newly added profile prints: the CV, which is the fuller document, as
 * with references. One stored without a choice prints on neither: it was there
 * before there was one, and must not turn up on a CV that is already public.
 */
export const NEW_PROFILE_DOCUMENTS: readonly ProfileDocument[] = ['cv'];

export interface OtherProfile {
	/**
	 * Stays with the entry when its name or address changes: a resume version
	 * that hides it names it by this (`otherContactKey`, resume-contact-fields.ts).
	 */
	id: string;
	name: string;
	url: string;
	/** The documents that print it. */
	documents: ProfileDocument[];
}

export const MAX_OTHER_PROFILES = 20;
export const MAX_PROFILE_NAME = 100;
export const MAX_PROFILE_URL = 2048;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * The address of a profile, or null when it is not one. A bare host gets
 * `https://` in front, since that is how people type one. Only http(s): these
 * become links on public pages, where a `javascript:` one would run.
 */
export function profileUrl(value: unknown): string | null {
	const raw = text(value);
	if (!raw || /\s/.test(raw)) return null;
	const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
	if (candidate.length > MAX_PROFILE_URL) return null;
	try {
		const { hostname, username } = new URL(candidate);
		// `javascript:x` and `mailto:a@b.nl` parse as a port or a user once
		// `https://` is in front; the first throws, the second has a username.
		if (username || !/^[^.]+(\.[^.]+)+$/.test(hostname)) return null;
		return candidate;
	} catch {
		return null;
	}
}

/** The host of a profile's address, without `www.`; null when it is no address. */
export function profileHost(value: unknown): string | null {
	const url = profileUrl(value);
	return url ? new URL(url).hostname.toLowerCase().replace(/^www\./, '') : null;
}

/** A name to start from, out of the domain: "Gitlab" for gitlab.com, "Substack" for alex.substack.com. */
export function suggestedProfileName(value: unknown): string {
	const labels = profileHost(value)?.split('.') ?? [];
	if (labels.length < 2) return '';
	// example.co.uk: the second level is part of the suffix.
	const countrySecondLevel =
		labels.length > 2 &&
		labels[labels.length - 1].length === 2 &&
		labels[labels.length - 2].length <= 3;
	const label = labels[labels.length - (countrySecondLevel ? 3 : 2)];
	return label.charAt(0).toUpperCase() + label.slice(1);
}

const addressKey = (url: string) =>
	url
		.toLowerCase()
		.replace(/^https?:\/\/(www\.)?/, '')
		.replace(/\/+$/, '');

const ID = /^[a-z0-9]{1,32}$/;

/**
 * The id of an entry that was stored without one: always the same for the same
 * address, so a version can name it before the list is next saved, which
 * stores the id. FNV-1a.
 */
function idFromAddress(url: string): string {
	let hash = 0x811c9dc5;
	for (const char of addressKey(url)) {
		hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
	}
	return hash.toString(36);
}

/** An id for a new entry. Not `crypto.randomUUID`, which a page on plain http lacks. */
export function newProfileId(): string {
	return `n${Math.random().toString(36).slice(2, 12)}`;
}

/** A stored choice of documents. It was one yes or no at first: `true` is both. */
function documentsOf(value: unknown): ProfileDocument[] {
	if (value === true) return [...PROFILE_DOCUMENTS];
	return Array.isArray(value) ? PROFILE_DOCUMENTS.filter((d) => value.includes(d)) : [];
}

/**
 * The usable entries of a stored, imported or posted list, each with an id no
 * other one has; anything else is dropped.
 */
export function asOtherProfiles(value: unknown): OtherProfile[] {
	if (!Array.isArray(value)) return [];
	const ids = new Set<string>();
	return value
		.flatMap((item): OtherProfile[] => {
			const url = profileUrl(item?.url);
			if (!url) return [];
			const name = (text(item.name) || suggestedProfileName(url)).slice(0, MAX_PROFILE_NAME);
			const own = ID.test(text(item.id)) ? text(item.id) : idFromAddress(url);
			let id = own;
			for (let n = 2; ids.has(id); n++) id = `${own.slice(0, 28)}x${n}`;
			ids.add(id);
			return [{ id, name, url, documents: documentsOf(item.documents) }];
		})
		.slice(0, MAX_OTHER_PROFILES);
}

/** The first list with the second's new addresses after it. */
export function mergeOtherProfiles(
	current: OtherProfile[],
	incoming: OtherProfile[]
): OtherProfile[] {
	const seen = new Set<string>();
	const merged = [...current, ...incoming].filter(({ url }) => {
		const key = addressKey(url);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	// Again, because the two can hold one id for different addresses.
	return asOtherProfiles(merged);
}

/** What an export made before 2026-12-29 holds instead of the list: a field per site. */
export interface LegacyProfileFields {
	stackoverflow_profile?: unknown;
	npm_profile?: unknown;
	pypi_profile?: unknown;
}

/** Those fields took any text, a bare username too, with or without its `~` or `@`. */
function fromSite(base: string, value: unknown): string {
	const raw = text(value);
	return raw && !/[./]/.test(raw) ? base + raw.replace(/^[~@]/, '') : raw;
}

/** The profiles of an export, from the list or from the fields older ones have. */
export function importedOtherProfiles(
	exported: LegacyProfileFields & { other_profiles?: unknown }
): OtherProfile[] {
	return mergeOtherProfiles(
		asOtherProfiles(exported.other_profiles),
		asOtherProfiles([
			{
				name: 'Stack Overflow',
				url: fromSite('https://stackoverflow.com/users/', exported.stackoverflow_profile)
			},
			{ name: 'npm', url: fromSite('https://www.npmjs.com/~', exported.npm_profile) },
			{ name: 'PyPI', url: fromSite('https://pypi.org/user/', exported.pypi_profile) }
		])
	);
}

/**
 * The list as text, one "Name: address" a line: how the import's review shows
 * it, whose fields are all strings, and what it sends back. Only what is new in
 * it counts then: ids and what prints are not in the text.
 */
export function formatOtherProfiles(list: OtherProfile[] | undefined): string | undefined {
	return list?.length ? list.map(({ name, url }) => `${name}: ${url}`).join('\n') : undefined;
}

export function parseOtherProfiles(value: unknown): OtherProfile[] {
	return asOtherProfiles(
		text(value)
			.split('\n')
			.map((line) => {
				const match = /^(.*): (\S+)$/.exec(line.trim());
				return match ? { name: match[1], url: match[2], documents: NEW_PROFILE_DOCUMENTS } : null;
			})
			.filter(Boolean)
	);
}
