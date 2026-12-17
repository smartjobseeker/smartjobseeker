/**
 * A file an agent put here for `add_jobs` to read, between the upload and the
 * call that reads it.
 *
 * An agent cannot send a file as a tool argument (`mcp/upload-grants.ts` says
 * why), so it asks for a link with `request_jobs_upload`, PUTs the bytes to
 * it, and names what it uploaded in `add_jobs`. The file is input, not a
 * record: nothing in the product shows it, and once its postings are added it
 * has done its job. So it is not a `files` row, which would outlive it with
 * nothing pointing at it, but a file in a directory of its own that is read
 * once and removed, and swept after a day if no call ever reads it.
 *
 * The profile's id is in the file's name, put there from the signed grant,
 * and a read looks only under the caller's profile: an upload id from another
 * profile names nothing here.
 */

import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const DIR = join(process.cwd(), 'uploads', 'job-imports');

/** An upload no call has read by then is not going to be. */
const KEEP_MS = 24 * 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Letters, digits and a dot only, so the extension cannot reach outside the directory. */
function safeExt(filename: string): string {
	const ext = extname(filename).toLowerCase();
	return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '';
}

function prefix(profileId: number, uploadId: string): string {
	return `${profileId}-${uploadId.toLowerCase()}`;
}

/** Remove uploads older than a day. Best effort: a failure leaves them for the next sweep. */
async function sweep(now: number): Promise<void> {
	const names = await readdir(DIR).catch(() => [] as string[]);
	await Promise.all(
		names.map(async (name) => {
			const path = join(DIR, name);
			const info = await stat(path).catch(() => null);
			if (info && now - info.mtimeMs > KEEP_MS) await rm(path, { force: true }).catch(() => {});
		})
	);
}

/**
 * Keep an uploaded file for this profile under the grant's id. Refuses a
 * second upload under the same id, which is what spends the link.
 */
export async function storeJobUpload(
	profileId: number,
	uploadId: string,
	filename: string,
	bytes: Uint8Array,
	now = Date.now()
): Promise<void> {
	if (!UUID.test(uploadId)) throw new Error('Not an upload id');
	await mkdir(DIR, { recursive: true });
	await sweep(now);
	const names = await readdir(DIR);
	if (names.some((name) => name.startsWith(prefix(profileId, uploadId)))) {
		throw Object.assign(new Error('This upload link has been used'), { code: 'EEXIST' });
	}
	await writeFile(join(DIR, prefix(profileId, uploadId) + safeExt(filename)), bytes, {
		flag: 'wx'
	});
}

/** The file this profile uploaded under that id, or null when there is none (or it was used). */
export async function readJobUpload(
	profileId: number,
	uploadId: string
): Promise<{ filename: string; bytes: Uint8Array } | null> {
	if (!UUID.test(uploadId)) return null;
	const names = await readdir(DIR).catch(() => [] as string[]);
	const name = names.find(
		(n) => n === prefix(profileId, uploadId) || n.startsWith(`${prefix(profileId, uploadId)}.`)
	);
	if (!name) return null;
	const bytes = await readFile(join(DIR, name)).catch(() => null);
	// The extension is all the readers need of the name: it decides how the
	// bytes are read.
	return bytes ? { filename: `upload${extname(name)}`, bytes: new Uint8Array(bytes) } : null;
}

/** Remove the file once its postings are added, so the same upload is not added twice. */
export async function dropJobUpload(profileId: number, uploadId: string): Promise<void> {
	if (!UUID.test(uploadId)) return;
	const names = await readdir(DIR).catch(() => [] as string[]);
	await Promise.all(
		names
			.filter((n) => n.startsWith(prefix(profileId, uploadId)))
			.map((n) => rm(join(DIR, n), { force: true }).catch(() => {}))
	);
}
