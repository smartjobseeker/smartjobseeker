/**
 * The older versions of a text field.
 *
 *  - `GET` says which fields of the item have any: `{ fields: ['summary'] }`
 *  - `GET ?field=summary` lists them, newest first
 *  - `POST ?field=summary` with `{ value }`, an older version, keeps the text the
 *    field holds now, so that version can be put back over it
 *  - `DELETE ?field=summary` removes them for good
 *
 * `entity` is a profile section, `profile` for the profile's own texts and
 * details, whose id is the profile's, or `profile_field_variant` for an
 * alternative wording. A translation is the field in its language: `summary.nl`.
 * Restoring itself goes through the field's own save.
 *
 * Until people were told that old texts are kept (`legal/notices.ts`), no field
 * has a version. Removing works all the same.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { changeIsLive } from '#lib/server/legal/notices.ts';
import {
	clearFieldHistory,
	fieldsWithHistory,
	historyFields,
	isHistoryEntity,
	keepBeforeRestore,
	ownedHistoryItem,
	readFieldHistory,
	type HistoryItem
} from '#lib/server/profile/field-history.ts';

async function requireItem(
	params: { entity: string; id: string },
	locals: App.Locals
): Promise<HistoryItem> {
	const user = requireAuth(locals);
	if (!isHistoryEntity(params.entity)) error(404, 'Nothing here keeps a history');
	const item = await ownedHistoryItem(params.entity, parseIntParam(params.id, 'item'), user.id);
	if (!item) error(403, 'Access denied');
	return item;
}

function requireField(item: HistoryItem, field: string | null): string {
	if (!field || !historyFields(item.entity).includes(field)) {
		error(400, 'This field keeps no history');
	}
	return field;
}

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const item = await requireItem(params, locals);
	const field = url.searchParams.get('field');
	if (!(await changeIsLive('field-history'))) return json({ fields: [], versions: [] });
	if (field === null) return json({ fields: await fieldsWithHistory(item) });
	return json({ versions: await readFieldHistory(item, requireField(item, field)) });
};

export const POST: RequestHandler = async ({ params, url, locals, request }) => {
	const item = await requireItem(params, locals);
	const field = requireField(item, url.searchParams.get('field'));
	const body = await request.json().catch(() => null);
	if (typeof body?.value !== 'string') error(400, 'Say which version to put back');
	const live = await changeIsLive('field-history');
	if (!live || !(await keepBeforeRestore(item, field, body.value))) {
		error(404, 'That version is no longer there');
	}
	return json({ success: true });
};

export const DELETE: RequestHandler = async ({ params, url, locals }) => {
	const item = await requireItem(params, locals);
	await clearFieldHistory(item, requireField(item, url.searchParams.get('field')));
	return json({ success: true });
};
