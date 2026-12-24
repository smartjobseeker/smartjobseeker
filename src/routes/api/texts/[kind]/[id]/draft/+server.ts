/**
 * /api/texts/[kind]/[id]/draft: the unsaved edit of a text, for its own page.
 *
 * GET what is stored, PUT what is typed, DELETE to discard it. A PUT or DELETE
 * based on a draft that has since changed answers 409 with the one there now.
 * See server/texts/text-drafts.ts.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestEvent, RequestHandler } from './$types';
import { getSelectedProfileId } from '#lib/server/profile/selected-profile.ts';
import { isTextKind, readOwnedText } from '#lib/server/texts/profile-texts.ts';
import {
	discardDraft,
	readDraft,
	writeDraft,
	type DraftWrite
} from '#lib/server/texts/text-drafts.ts';
import { parseIntParam, readJson, requireAuth } from '#lib/server/utils/api-helpers.ts';
import {
	parseBody,
	textDraftDiscardSchema,
	textDraftSchema
} from '#lib/server/validation/api-schemas.ts';

/** The longest draft (`textDraftSchema`) in its widest characters, with room for the rest. */
const MAX_BODY_BYTES = 1_000_000;
const body = ({ request }: RequestEvent) => readJson(request, MAX_BODY_BYTES);

/** The text the address names, when it is the signed-in profile's. */
async function ownText({ params, locals, cookies }: RequestEvent) {
	const user = requireAuth(locals);
	const id = parseIntParam(params.id, 'text');
	const profileId = await getSelectedProfileId(cookies, user.id);
	if (!isTextKind(params.kind) || !profileId || !(await readOwnedText(params.kind, id, profileId)))
		error(404, 'Text not found');
	return { kind: params.kind, id };
}

const answer = ({ ok, draft }: DraftWrite) => json({ draft }, { status: ok ? 200 : 409 });

export const GET: RequestHandler = async (event) => {
	const { kind, id } = await ownText(event);
	return json({ draft: await readDraft(kind, id) });
};

export const PUT: RequestHandler = async (event) => {
	const { kind, id } = await ownText(event);
	const { revision, ...draft } = parseBody(textDraftSchema, await body(event));
	return answer(await writeDraft(kind, id, draft, revision));
};

export const DELETE: RequestHandler = async (event) => {
	const { kind, id } = await ownText(event);
	const { revision } = parseBody(textDraftDiscardSchema, await body(event));
	return answer(await discardDraft(kind, id, revision));
};
