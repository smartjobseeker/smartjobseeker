/**
 * The applicant's profiles elsewhere, beyond LinkedIn and GitHub, which have
 * columns of their own: any site, under the name the applicant gives it.
 *
 * We keep no list of sites. A name is suggested from the address, and the icon
 * is the site's own (`/api/site-logo/<host>`).
 */

export interface OtherProfile {
	name: string;
	url: string;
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

/** The usable entries of a stored, imported or posted list; anything else is dropped. */
export function asOtherProfiles(value: unknown): OtherProfile[] {
	if (!Array.isArray(value)) return [];
	return value
		.flatMap((item): OtherProfile[] => {
			const url = profileUrl(item?.url);
			if (!url) return [];
			const name = (text(item.name) || suggestedProfileName(url)).slice(0, MAX_PROFILE_NAME);
			return [{ name, url }];
		})
		.slice(0, MAX_OTHER_PROFILES);
}

const addressKey = (url: string) =>
	url
		.toLowerCase()
		.replace(/^https?:\/\/(www\.)?/, '')
		.replace(/\/+$/, '');

/** The first list with the second's new addresses after it. */
export function mergeOtherProfiles(
	current: OtherProfile[],
	incoming: OtherProfile[]
): OtherProfile[] {
	const seen = new Set<string>();
	return [...current, ...incoming].filter(({ url }) => {
		const key = addressKey(url);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** What an export made before 2026-12-29 holds instead of the list: a field per site. */
export interface LegacyProfileFields {
	stackoverflow_profile?: unknown;
	npm_profile?: unknown;
	pypi_profile?: unknown;
}

/** Those fields took any text, a bare username too. */
function fromSite(base: string, value: unknown): string {
	const raw = text(value);
	return raw && !/[./]/.test(raw) ? base + raw : raw;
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
 * it, whose fields are all strings, and what it sends back.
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
				return match ? { name: match[1], url: match[2] } : null;
			})
			.filter(Boolean)
	);
}
