/**
 * The sections whose entries can be hidden, and what hiding one means there.
 */
import type { ProfileResourceName } from './types';

/**
 * Sections an entry can be taken off every document from — and why the other
 * three cannot.
 *
 * Visibility on a rendered resume or CV is decided by `tags`, through
 * `profile-filter.ts`: the `!resume` + `!cv` pair (`#lib/profile-visibility`'s
 * "profile-only") holds an item back from every base template while leaving any
 * per-version tag it carries intact. A section qualifies when it has a `tags`
 * column AND every document renderer that prints it puts it through that
 * filter. Languages are rendered straight from the profile with no filter at
 * all. References have no `tags` column: they print by a fixed rule (the CV and
 * not the resume, `REFERENCE_TAGS`), which only a per-document decision on the
 * application's resume page changes. Highlights have no `tags` column either.
 * So for those three there is simply no way to hide an entry from every
 * document — not from the assistant and not from the UI either.
 *
 * Certificates were the fourth until 2026-10-05, when they got the column and
 * both renderers began filtering them. They are filtered on tags alone, with no
 * override entity: tailoring decides nothing about a certificate, so no
 * per-job version has an exception to make.
 *
 * The child collections split on the same test rather than on being children:
 *
 *  - **Role achievements** have `tags` and are filtered in both renderers
 *    (`ProfileDisplay` and `StructuredResume` each call `filterOnTags` with
 *    `OVERRIDE_ENTITIES.achievement`), so they hide.
 *  - **Role technologies** have `tags`, are filtered in `StructuredResume`, and
 *    are not printed by `ProfileDisplay` at all — nothing to filter is not the
 *    same failure as printing them unfiltered, so they hide too.
 *  - **Role projects** print under their role on both renderers since
 *    2026-12 (planning/ROLE-PROJECT-PARITY.md), through `filterOnTags` with
 *    `OVERRIDE_ENTITIES.roleProject`, so they hide.
 *  - **Side-project achievements** have no `tags` column.
 *  - **Project technologies and side-project technologies** carry `tags`
 *    (migrations 0078 and 0082), but only the public site lists them. A hide
 *    writes the document pair, which would leave them exactly where they
 *    were, so they stay out; the Site switch on the chips is how they come off
 *    the site.
 *
 * The public portfolio at /p/[slug]/portfolio reads the same tags, with
 * `portfolio` as its base template, so the site has a switch of its own beside
 * the resume and the CV. It is a portfolio page rather than a document, and this
 * list is about documents; the hide contract says "every CV and every export"
 * and means it.
 *
 * Skills and their categories are filtered on both sides — `ProfileDisplay`
 * filters the groups and then the skills inside each, and `StructuredResume`
 * does the same and additionally drops a group left with nothing in it. The
 * mechanism is already load-bearing there: the job page's "keep it, but off my
 * CV" control writes exactly this pair, which is what `profile_only` means in
 * `skill-visibility.ts`.
 *
 * `status` is NOT that mechanism, though it reads like one and was taken for it
 * when `hide_*` was built. Every section's `status` defaults to `'draft'`,
 * `resume/apply-diff.ts` writes `'draft'` for every row it imports and never
 * promotes them, and **nothing anywhere filters a section row on it** — measured
 * on the dev database, 30 of 73 work experiences and 12 of 24 languages sit at
 * `'draft'` and print on every document. So hiding through `status` was a write
 * that changed nothing while the assistant reported it done.
 *
 * Declared rather than derived from `'tags' in fields`, because the column is
 * only half of it: highlights would pass that test on a column the renderers
 * never consult. A test asserts the other half — that every name here does have
 * the column the mechanism writes.
 */
export const HIDEABLE_RESOURCES = [
	'work_experience',
	'work_experience_achievement',
	'work_experience_technology',
	'work_experience_project',
	'education',
	'side_project',
	'skill',
	'skill_category',
	'certificate'
] as const;

export type HideableResourceName = (typeof HIDEABLE_RESOURCES)[number];

export function isHideable(name: ProfileResourceName): name is HideableResourceName {
	return (HIDEABLE_RESOURCES as readonly string[]).includes(name);
}
