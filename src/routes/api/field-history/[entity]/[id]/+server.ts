/**
 * The older versions of a text field.
 *
 *  - `GET` says which fields of the item have any: `{ fields: ['summary'] }`
 *  - `GET ?field=summary` lists them, newest first
 *  - `DELETE ?field=summary` removes them for good
 *
 * `entity` is a profile section, or `profile` for the profile's own texts and
 * details, whose id is the profile's. Restoring goes through the field's own
 * save, so there is no verb for it here.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import {
	clearFieldHistory,
	fieldsWithHistory,
	historyFields,
	isHistoryEntity,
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
	if (field === null) return json({ fields: await fieldsWithHistory(item) });
	return json({ versions: await readFieldHistory(item, requireField(item, field)) });
};

export const DELETE: RequestHandler = async ({ params, url, locals }) => {
	const item = await requireItem(params, locals);
	await clearFieldHistory(item, requireField(item, url.searchParams.get('field')));
	return json({ success: true });
};
