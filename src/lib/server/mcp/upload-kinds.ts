/**
 * What `request_upload` hands out a link for, and the tool each kind was.
 *
 * Three tools said the same three steps, for a file on an activity entry, a
 * picture in the media library and a file of job postings. The generic list has
 * the one, and the three names stay callable.
 *
 * A leaf module: `folded.ts` and the tool definitions both read it.
 */

/** The one tool the generic list has for an upload link. */
export const REQUEST_UPLOAD_TOOL = 'request_upload';

export const UPLOAD_KINDS = {
	activity_file: 'request_file_upload',
	picture: 'request_image_upload',
	jobs: 'request_jobs_upload'
} as const;

export type UploadKind = keyof typeof UPLOAD_KINDS;

export const UPLOAD_KIND_NAMES = Object.keys(UPLOAD_KINDS) as UploadKind[];

export function isUploadKind(value: unknown): value is UploadKind {
	return typeof value === 'string' && value in UPLOAD_KINDS;
}
