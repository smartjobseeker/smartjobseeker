/**
 * Registry of contact fields a resume version may hide.
 *
 * Contact details live as scalar columns on the `profiles` table, so — unlike
 * work experiences or skills, which are rows carrying their own `tags` — they
 * can't be tagged per-version. Instead a version stores per-field visibility as
 * `hide:<key>` tokens in its `toggles` array (aggregated across the extension
 * chain by createProfileFilter, see profile-filter.ts).
 *
 * Contact fields default to VISIBLE: a token only ever *removes* one, so
 * existing versions are unaffected and only a version that opts out loses a
 * field. (The `nationality` toggle works the opposite, opt-in, way — it is not
 * a `hide:` token and is left untouched here.)
 *
 * This list is the single source of truth for which contact fields are
 * togglable plus their labels; both resume templates (ProfileDisplay and
 * StructuredResume) and the version editor derive from it. Keys are stable
 * identifiers deliberately decoupled from DB column names — rename a column and
 * only the accessor in the template moves, the stored tokens keep working.
 *
 * The `hide:` prefix is reserved exclusively for contact visibility, which is
 * what makes save-time cleanup possible: buildToggles() re-derives every
 * `hide:*` token from this registry, so a token for a field that was later
 * removed simply isn't regenerated.
 *
 * The applicant's profiles on other sites (lib/other-profiles.ts) are contact
 * fields as well, one each, under `other:<id>`. They are the profile's, not
 * this registry's, and one prints only once the applicant ticked it there.
 */
import { normalizeTemplateType } from './profile-visibility.ts';
import { asOtherProfiles, type OtherProfile } from './other-profiles.ts';

/** What the page that edits a document calls a contact detail (document-editing.ts). */
export const CONTACT_ENTITY = 'contact';

/** One contact detail of a document, and whether it prints. */
export interface ContactState extends ContactFieldDef {
	on: boolean;
}

export interface ContactFieldDef {
	key: string;
	label: string;
}

export const CONTACT_FIELDS: ContactFieldDef[] = [
	{ key: 'email', label: 'Email' },
	{ key: 'phone', label: 'Phone' },
	{ key: 'location', label: 'Location' },
	{ key: 'website', label: 'Website' },
	{ key: 'linkedin', label: 'LinkedIn' },
	{ key: 'github', label: 'GitHub' }
];

/**
 * Whether a contact field is hidden, given a version's aggregated toggles.
 */
export function isContactHidden(key: string, toggles: string[] | unknown): boolean {
	return Array.isArray(toggles) && toggles.includes(`hide:${key}`);
}

/**
 * The toggles a document goes by: its version's own, then those of every
 * version it builds on, in that order.
 *
 * A version hides a contact detail with `hide:<key>`, and one built on it hides
 * it too. `show:<key>` puts it back on a version for one job; the first to say
 * something about a detail decides. What comes out holds `hide:` tokens only.
 */
export function chainToggles(chain: ReadonlyArray<unknown>): string[] {
	const rest: string[] = [];
	const hidden = new Map<string, boolean>();
	for (const own of chain) {
		if (!Array.isArray(own)) continue;
		for (const toggle of own.map(String)) {
			const [, does, key] = /^(hide|show):(.+)$/.exec(toggle) ?? [];
			if (!key) rest.push(toggle);
			else if (!hidden.has(key)) hidden.set(key, does === 'hide');
		}
	}
	return [...rest, ...[...hidden].filter(([, off]) => off).map(([key]) => `hide:${key}`)];
}

/**
 * A version's own toggles with one contact detail shown or hidden. `inherited`
 * are the toggles of the versions it builds on: it only says what they don't.
 */
export function withContact(
	own: unknown,
	key: string,
	on: boolean,
	inherited: ReadonlyArray<string>
): string[] {
	const rest = (Array.isArray(own) ? own.map(String) : []).filter(
		(toggle) => toggle !== `hide:${key}` && toggle !== `show:${key}`
	);
	if (on === !isContactHidden(key, inherited)) return rest;
	return [...rest, `${on ? 'show' : 'hide'}:${key}`];
}

/** The contact key of a profile on another site. */
export const otherContactKey = (id: string): string => `other:${id}`;

/**
 * The other profiles a document prints: the ones the applicant put on that kind
 * of document (`type`), not hidden by its version.
 */
export function printedOtherProfiles(
	stored: unknown,
	toggles: string[] | unknown,
	type: string | null | undefined,
	/** Which to draw whatever the version says, on the page that edits the document. */
	decide?: (entityType: string, key: string) => boolean | undefined
): OtherProfile[] {
	const document = normalizeTemplateType(type);
	return asOtherProfiles(stored).filter(({ id, documents }) => {
		const key = otherContactKey(id);
		return (
			documents.some((d) => d === document) &&
			(decide?.(CONTACT_ENTITY, key) ?? !isContactHidden(key, toggles))
		);
	});
}

/** The other profiles a version can hide: the ones the applicant ticked for documents. */
export function otherContactFields(stored: unknown): ContactFieldDef[] {
	return asOtherProfiles(stored)
		.filter(({ documents }) => documents.length > 0)
		.map(({ id, name, documents }) => ({
			key: otherContactKey(id),
			label:
				documents.length > 1 ? name : `${name} (${documents[0] === 'cv' ? 'CV' : 'resume'} only)`
		}));
}

/**
 * Build the `toggles` array to persist for a version, given the contact keys
 * the user wants VISIBLE. Contact `hide:*` tokens are regenerated fresh from
 * the registry, so any token for a removed/renamed field is dropped
 * automatically (self-cleaning). Non-contact toggles (e.g. "nationality") are
 * preserved untouched.
 *
 * `others` are the profiles on other sites: `offered`, the keys the user was
 * shown a checkbox for, and `all`, every one the profile has. One they were not
 * shown keeps the token it had, so unticking a profile and ticking it again
 * doesn't print it on a version that hides it; one that is gone loses it.
 */
export function buildToggles(
	visibleContactKeys: Iterable<string>,
	existingToggles: string[] | unknown,
	others: { offered: string[]; all: string[] } = { offered: [], all: [] }
): string[] {
	const visible = new Set(visibleContactKeys);
	// Keep everything that isn't a contact hide-token; the `hide:` prefix is ours
	// alone, so dropping all of them here also garbage-collects orphans.
	const preserved = (Array.isArray(existingToggles) ? existingToggles : []).filter(
		(t): t is string =>
			typeof t === 'string' &&
			(!t.startsWith('hide:') ||
				others.all.some((key) => t === `hide:${key}` && !others.offered.includes(key)))
	);
	const hidden = [
		...CONTACT_FIELDS.map((f) => f.key),
		...others.all.filter((key) => others.offered.includes(key))
	]
		.filter((key) => !visible.has(key))
		.map((key) => `hide:${key}`);
	// Hidden now, so no longer shown in spite of the version it builds on.
	const shown = preserved.filter((t) => !hidden.includes(t.replace(/^show:/, 'hide:')));
	return [...shown, ...hidden];
}
