import { error } from '@sveltejs/kit';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { publicRendition } from '#lib/server/media/serve.ts';
import { publicPagesClosed } from '#lib/server/profile/access-control.ts';
import type { RequestHandler } from './$types';

const UPLOADS_DIR = join(process.cwd(), 'uploads', 'files');

/**
 * Public assets, addressed by file id.
 *
 * Unauthenticated by design: a shared resume and a public profile page render
 * these to readers who are not signed in, and a rendered PDF fetches them the
 * same way. There is no caller to ask about, which is the whole difficulty.
 *
 * **`files` is a shared table and most of it is not public.** It holds CVs sent
 * with applications, profile export archives, activity-entry attachments,
 * feedback uploads, project images, the CV a profile was created from, and the
 * uploads `import_logs` keeps for re-parsing. This route used to serve a row to
 * anyone who named it, so every one of those was one guessed uuid from being
 * read, at `public, max-age=31536000`.
 *
 * So it answers for a file that is *reachable as a public asset*, and 404s for
 * everything else. An allowlist and not a denylist on purpose: the failure of
 * forgetting to add a shape here is an image that does not load, which someone
 * notices; the failure of forgetting to exclude one is a private file served
 * for a year, which nobody does.
 *
 * Two kinds of id are served here. A file id, for template artwork. And,
 * since 2026-11, a media library rendition id: the profile photo, the logos
 * and banners of roles, schools and side projects, and a portfolio theme's
 * images all point at renditions, and one is public only while such a slot
 * points at it (`server/media/references.ts` keeps that list, an allowlist
 * for the same reason as this one). An id that is not a file is tried as a
 * rendition; both are random uuids, so the two cannot collide.
 *
 * The template check reads `presentation_template_assets`, which is an indexed
 * lookup. It used to be `config::text ILIKE '%<id>%'` over the jsonb, because
 * the ids lived in there; they are rows now, so this is the one branch that
 * stopped being a scan.
 *
 * Everything private has a door of its own that checks who is asking:
 * `/api/profile/[id]/documents/[docId]/download` for project attachments,
 * `/applications/[id]/activity/download` for what was sent, the profile-export
 * download, and `/admin/files/download` for the file browser.
 */
const PUBLIC_REFERENCES = sql`
	EXISTS (SELECT 1 FROM presentation_template_assets WHERE file_id = files.id)
`;

const OWNERS = sql`
	(SELECT array_agg(DISTINCT p.user_id)
	   FROM presentation_template_assets a
	   JOIN presentation_templates t ON t.id = a.template_id
	   JOIN profiles p ON p.id = t.profile_id
	  WHERE a.file_id = files.id)
`;

/** Whether every account that uses it is shut out, and its public pages with it. */
async function allClosed(owners: AssetRow['owners']): Promise<boolean> {
	for (const owner of owners ?? []) if (!(await publicPagesClosed(owner))) return false;
	return true;
}

/**
 * `files.id` is a `uuid` column, so a path segment that isn't one reaches
 * Postgres as an invalid cast and comes back as a 500, not the 404 the route
 * means. Scanners probe this prefix constantly — `/assets/.env`,
 * `/assets/mail.json`, `/assets/manifest.json` — and every probe was landing in
 * GlitchTip as an application error with the failing query and its parameters
 * in the title (9 issues, 84 events). `isFrameworkClientError` never saw them:
 * it matches SvelteKit's own `Not found:` message, and this failed a step
 * earlier than that.
 *
 * Checking the shape first turns those back into the 404 they always were.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface AssetRow {
	filename_disk: string | null;
	type: string | null;
	is_public: boolean;
	/** The accounts whose templates use it. */
	owners: (string | null)[] | null;
}

export const GET: RequestHandler = async ({ params }) => {
	if (!UUID_RE.test(params.id)) throw error(404);

	// One statement, so the lookup and the public test cannot disagree — and so
	// that "a row exists but is not public" stays distinguishable from "no row",
	// which is the only warning worth logging here.
	const rows = await queryRawDirect<AssetRow>(sql`
		SELECT filename_disk, type, (${PUBLIC_REFERENCES}) AS is_public, ${OWNERS} AS owners
		  FROM files
		 WHERE id = ${params.id}::uuid
	`);
	const file = rows[0];

	if (!file) {
		const rendition = await publicRendition(params.id);
		if (!rendition) throw error(404);
		return image(rendition.bytes, rendition.type);
	}
	if (!file.is_public) {
		// Either a private file someone is probing for, or a genuinely public
		// kind that nothing above knows about yet. The second reads as an image
		// that silently stopped loading, so leave a breadcrumb for it.
		console.warn(`[assets] refused non-public file ${params.id}`);
		throw error(404);
	}
	if (!file.filename_disk || (await allClosed(file.owners))) throw error(404);
	if (!file.type || !PICTURE_TYPES.has(file.type)) {
		console.warn(`[assets] refused ${params.id}: ${file.type ?? 'no type'} is not a picture`);
		throw error(404);
	}

	let buffer: Buffer;
	try {
		buffer = await readFile(join(UPLOADS_DIR, file.filename_disk));
	} catch {
		throw error(404);
	}

	return image(buffer, file.type);
};

/**
 * What a template asset may be served as. A template's artwork is pictures,
 * and a row's type comes from the name its file arrived under, which a profile
 * import takes from the archive. Without this list an archive could name an
 * asset `page.html` and have it served from the app's own origin, to anyone,
 * as a page: script that runs with the reader's session.
 */
const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function image(buffer: Buffer, type: string): Response {
	return new Response(new Uint8Array(buffer), {
		headers: {
			'Content-Type': type,
			// The allowlist decides which files are served; this decides they are
			// served as what they claim to be. Sniffing is how a stored blob on the
			// app origin turns into a document the browser will execute.
			'X-Content-Type-Options': 'nosniff',
			// And this covers the address being opened as a page of its own, which
			// matters for an SVG rendition: nothing in it loads or runs, and it has
			// no origin to act with. A picture shown in an <img> is not affected.
			'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
			// The bytes behind an id never change, but whether it may be seen does:
			// an account can be closed, and a picture taken down.
			'Cache-Control': 'public, max-age=86400'
		}
	});
}
