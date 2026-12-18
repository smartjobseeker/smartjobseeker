/**
 * The door bytes come in through.
 *
 * Separate from `/api/mcp` because it is not JSON-RPC and must not be: a file
 * arriving as a tool argument travels through the model's context, which for
 * anything worth attaching costs more tokens than a context window holds. The
 * agent asks for a link with `request_file_upload` and then PUTs the file here
 * itself, so the bytes are never seen by the model at all.
 *
 * ## The link is the credential
 *
 * The signed grant says what may be written: one file, on one entry, of one
 * profile, for fifteen minutes. It also names the key it was issued to, and
 * that key is looked up again here, so a key revoked, expired, narrowed to read
 * or moved to another profile since then closes its links as well.
 *
 * No authorization header is needed, and one that is sent is not read. This
 * door used to require the key too; `upload-grants.ts` says why that asked
 * agents for something their clients keep from them.
 *
 * Three kinds of grant come through it. `request_file_upload`'s puts a file on
 * an activity entry; `request_image_upload`'s puts a picture into the profile's
 * media library, for a project's screenshots or logo; `request_jobs_upload`'s
 * keeps a file of job postings for `add_jobs` to read. They are signed apart,
 * so no link can be spent as another.
 */

import { isHttpError } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { verifyMcpKeyById } from '#lib/server/mcp/keys.ts';
import {
	MAX_UPLOAD_BYTES,
	verifyJobsGrant,
	verifyMediaGrant,
	verifyUploadGrant,
	type VerifiedJobsGrant,
	type VerifiedMediaGrant
} from '#lib/server/mcp/upload-grants.ts';
import { storeJobUpload } from '#lib/server/jobs/job-uploads.ts';
import { attachFileToRecord } from '#lib/server/applications/record-files.ts';
import {
	consumeUploadQuota,
	createRateLimitResponse,
	mcpRateLimiter,
	uploadLimitResponse
} from '#lib/server/middleware/rate-limit.ts';
import { createMediaItem } from '#lib/server/media/items.ts';
import { MediaUploadError } from '#lib/server/media/originals.ts';
import { isMediaKind } from '#lib/media-library.ts';

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

/** The request's body, or the response refusing it. */
async function readBody(request: Request): Promise<Buffer | Response> {
	// The declared length first, so an oversized body is refused before it is
	// read into memory rather than after.
	const declared = Number(request.headers.get('content-length') ?? '');
	if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
		return json({ error: `That file is larger than the ${MAX_UPLOAD_BYTES} byte limit.` }, 413);
	}

	const buffer = Buffer.from(await request.arrayBuffer());
	if (buffer.length === 0) {
		return json({ error: 'The request body was empty — send the file as the raw body.' }, 400);
	}
	// Again on the real bytes: content-length is the client's claim about them.
	if (buffer.length > MAX_UPLOAD_BYTES) {
		return json({ error: `That file is larger than the ${MAX_UPLOAD_BYTES} byte limit.` }, 413);
	}
	return buffer;
}

/** The same key checks an entry grant gets, for either kind of grant. */
async function keyRefusal(grant: { keyId: number; profileId: number }): Promise<Response | null> {
	// Before the lookup, so a link replayed in a loop costs a counter, not a query.
	if (!(await mcpRateLimiter.consumeKey(`mcp:${grant.keyId}`))) {
		return createRateLimitResponse(mcpRateLimiter.retryAfterSeconds());
	}

	const key = await verifyMcpKeyById(grant.keyId);
	if (!key || key.profileId !== grant.profileId) {
		return json(
			{
				error:
					'The key this link was issued to no longer works, so neither does the link. ' +
					'Check the key on the Connected Apps page.'
			},
			403
		);
	}
	if (key.scope === 'read') {
		return json({ error: 'This key is read-only, so it cannot upload anything.' }, 403);
	}
	// The account's upload quota, shared with every upload page in the app: a
	// link per file is cheap to ask for, so the links alone bound nothing.
	const wait = await consumeUploadQuota(key.userId);
	if (wait !== null) return uploadLimitResponse(wait);
	return null;
}

/** A Postgres unique violation or a file already on disk: the grant's file id is taken. */
function isSpent(err: unknown): boolean {
	const code = (err as { code?: string; cause?: { code?: string } } | null)?.code;
	const cause = (err as { cause?: { code?: string } } | null)?.cause?.code;
	return code === 'EEXIST' || code === '23505' || cause === '23505';
}

/**
 * A picture into the profile's media library, for a project's screenshots or
 * logo. Nothing shows it yet: the agent names it next, by the id this returns.
 */
async function putMedia(grant: VerifiedMediaGrant, request: Request): Promise<Response> {
	const refused = await keyRefusal(grant);
	if (refused) return refused;

	const body = await readBody(request);
	if (body instanceof Response) return body;

	let item;
	try {
		item = await createMediaItem({
			profileId: grant.profileId,
			kind: isMediaKind(grant.kind) ? grant.kind : 'other',
			// From the grant, as the entry upload does: the name it was asked for.
			filename: grant.filename,
			bytes: body,
			fileId: grant.fileId
		});
	} catch (err) {
		if (isSpent(err)) {
			return json(
				{ error: 'This link has been used. Call request_image_upload for a new one.' },
				409
			);
		}
		if (err instanceof MediaUploadError) return json({ error: err.message }, 400);
		if (isHttpError(err)) return json({ error: err.body.message }, err.status);
		throw err;
	}

	return json({
		uploaded: true,
		media_id: item.id,
		name: item.label,
		width: item.width,
		height: item.height,
		message:
			`In their media library as picture ${item.id} ("${item.label}"). Nothing shows it ` +
			`yet: add it to a project with add_side_project_screenshot or ` +
			`add_work_experience_project_screenshot, or make it a logo with set_<project>_logo, ` +
			`naming media_id ${item.id}.`
	});
}

/**
 * A file of job postings, kept for `add_jobs` to read. Nothing is read out of
 * it yet: the call that names it does that, and answers with what it added.
 */
async function putJobs(grant: VerifiedJobsGrant, request: Request): Promise<Response> {
	const refused = await keyRefusal(grant);
	if (refused) return refused;

	const body = await readBody(request);
	if (body instanceof Response) return body;

	try {
		await storeJobUpload(grant.profileId, grant.uploadId, grant.filename, body);
	} catch (err) {
		if (isSpent(err)) {
			return json(
				{ error: 'This link has been used. Call request_jobs_upload for a new one.' },
				409
			);
		}
		throw err;
	}

	return json({
		uploaded: true,
		upload_id: grant.uploadId,
		bytes: body.length,
		message:
			`Kept as upload ${grant.uploadId}. Nothing is added yet: call add_jobs with ` +
			`jobs_upload_id "${grant.uploadId}" to add the postings in it.`
	});
}

export const PUT: RequestHandler = async ({ request, url }) => {
	const grantToken = url.searchParams.get('grant');
	if (!grantToken) {
		return json(
			{ error: 'No grant. Call request_file_upload or request_image_upload first.' },
			400
		);
	}

	const media = verifyMediaGrant(grantToken);
	if (media) return putMedia(media, request);

	const jobs = verifyJobsGrant(grantToken);
	if (jobs) return putJobs(jobs, request);

	const grant = verifyUploadGrant(grantToken);
	if (!grant) {
		return json(
			{ error: 'That upload link is not valid any more. Call request_file_upload for a new one.' },
			403
		);
	}

	const refused = await keyRefusal(grant);
	if (refused) return refused;

	const buffer = await readBody(request);
	if (buffer instanceof Response) return buffer;

	const result = await attachFileToRecord({
		recordId: grant.recordId,
		applicationId: grant.applicationId,
		profileId: grant.profileId,
		// From the grant, not from the request: the extension decides how the file
		// is typed and read, and it was signed so that the link and the bytes
		// cannot disagree about what arrived.
		filename: grant.filename,
		buffer
	});

	if ('error' in result) return json({ error: result.error }, 409);

	return json({
		attached: true,
		entry_id: grant.recordId,
		file_id: result.fileId,
		bytes: buffer.length,
		extracted: result.extracted,
		message: result.extracted
			? `Attached to entry ${grant.recordId}, and its text was read into the entry.`
			: `Attached to entry ${grant.recordId}. No text could be read out of it — normal ` +
				`for a photograph or a scan with no text layer. The file is on the entry and ` +
				`downloadable; what the entry says is unchanged.`
	});
};
