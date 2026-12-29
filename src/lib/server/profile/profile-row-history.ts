/**
 * The profile row's own edits, in the change log.
 *
 * The profile is not a section (see `PROFILE_FIELDS` in `api/profile/[id]`), so
 * `write.ts` never records it. Its columns land under two actions:
 *
 *  - the texts under `edit_profile`, spelled as the assistant spells them
 *    (`profile.summary`), so a person's edit and an agent's are one history with
 *    one undo;
 *  - everything else under `edit_basic_info`, which is a person's alone. It is
 *    not a capability on purpose: no agent may write a name or an address (see
 *    `basic-info.ts`), and none may read an old one either, so `list_changes`
 *    leaves these out.
 */
import { and, eq, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profiles } from '#lib/server/db/schema.ts';
import { isBasicInfoColumn, PROFILE_ROW } from './basic-info';
import { recordChangeQuietly } from './change-log';

export const EDIT_BASIC_INFO = 'edit_basic_info';

export const BASIC_INFO_PAGE = { name: 'Basic Info', path: '/profile/edit' };

/** The columns only a person edits. The browser's language and timezone are settings, not texts. */
export const PROFILE_DETAIL_COLUMNS = [
	'name',
	'slug',
	'email_address',
	'phone_number',
	'personal_website',
	'location',
	'location_url',
	'location_timezone',
	'linkedin_profile',
	'github_profile',
	'country_code',
	'company_name',
	'street_address',
	'postal_code',
	'city',
	'vat_id',
	'kvk_number',
	'business_activities'
] as const;

type DetailColumn = (typeof PROFILE_DETAIL_COLUMNS)[number];

export function isDetailColumn(column: string): column is DetailColumn {
	return (PROFILE_DETAIL_COLUMNS as readonly string[]).includes(column);
}

/** Record a save of the profile row. `before` is the row as it was. */
export async function recordProfileRowEdit(
	profileId: number,
	written: Record<string, unknown>,
	before: Record<string, unknown>
): Promise<void> {
	const texts = Object.keys(written).filter(isBasicInfoColumn);
	const details = Object.keys(written).filter(isDetailColumn);

	const record = async (action: string, label: string, columns: string[], prefix: string) => {
		if (columns.length === 0) return;
		const pick = (from: Record<string, unknown>) =>
			Object.fromEntries(columns.map((column) => [`${prefix}${column}`, from[column] ?? null]));
		await recordChangeQuietly({
			profileId,
			source: 'ui',
			action,
			target: { id: profileId, label },
			fields: pick(written),
			previous: pick(before)
		});
	};

	await record('edit_profile', 'your profile texts', texts, `${PROFILE_ROW}.`);
	await record(EDIT_BASIC_INFO, 'your details', details, '');
}

/** Put the details a change replaced back. Throws with a sentence for the applicant. */
export async function revertBasicInfo(
	profileId: number,
	previous: Record<string, unknown>
): Promise<void> {
	const patch = Object.fromEntries(
		Object.entries(previous).filter(([column]) => isDetailColumn(column))
	);
	if (Object.keys(patch).length === 0) {
		throw new Error('This change recorded nothing that can be put back.');
	}

	if (typeof patch.slug === 'string') {
		const taken = await db.query.profiles.findFirst({
			where: and(eq(profiles.slug, patch.slug), ne(profiles.id, profileId)),
			columns: { id: true }
		});
		if (taken) throw new Error('Another profile uses that URL slug now.');
	}

	await db
		.update(profiles)
		.set({ ...patch, date_updated: new Date(), printed_updated: new Date() })
		.where(eq(profiles.id, profileId));
}
