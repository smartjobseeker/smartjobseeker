/**
 * Upload links, and connecting a browser.
 */
import { readProfileApplication } from '#lib/server/applications/profile-applications.ts';
import { DEVICE_NAME_MAX, ENROL_MAX_AGE_MS, signEnrolGrant } from '../device-enrolment';
import { listApiKeys } from '#lib/server/auth/api-key.ts';
import { fetchUserSjsBrowserStatus } from '#lib/server/sjs-browser-status.ts';
import { deviceLocaleFor } from '#lib/server/sjs-browser-locale.ts';
import { deviceLocaleEnv } from '#lib/sjs-browser-locale.ts';
import {
	GRANT_MAX_AGE_MS,
	MAX_UPLOAD_BYTES,
	signJobsGrant,
	signMediaGrant,
	signUploadGrant
} from '../upload-grants';
import { randomUUID } from 'node:crypto';
import { isMediaKind } from '#lib/media-library.ts';
import { isSupportedUpload, SUPPORTED_UPLOAD_EXTENSIONS } from '#lib/server/files.ts';
import { findAttachableRecord } from '#lib/server/applications/record-files.ts';
import { getEnv } from '#lib/tools/get-env.ts';
import type { VerifiedMcpKey } from '../keys';
import { isUploadKind, UPLOAD_KIND_NAMES } from '../upload-kinds';
import { putsFilesDirectly } from '../tiers';
import { type Args, type ToolResult, fail, argInt, ok, absoluteUrl } from './result';

/* ------------------------------------------------------------------ *
 * Entry point
 * ------------------------------------------------------------------ */

/** `request_upload`: the kind picks which of the three links below is minted. */
export async function requestUpload(args: Args, key: VerifiedMcpKey): Promise<ToolResult> {
	const { kind, picture_kind: pictureKind, ...rest } = args;
	if (!isUploadKind(kind)) {
		return fail(`"kind" is required, and is one of: ${UPLOAD_KIND_NAMES.join(', ')}.`);
	}
	if (kind === 'activity_file') return requestFileUpload(rest, key);
	if (kind === 'jobs') return requestJobsUpload(rest, key);
	return requestImageUpload({ ...rest, kind: pictureKind }, key);
}

/** Why a key that may not put files in is refused, and what to do instead. */
function noDirectFiles(what: string): string {
	return (
		`This key cannot ${what}: a file is stored as soon as it is sent, with nothing for the ` +
		`applicant to approve, so it takes a key set to "Add things directly". They can change ` +
		`that on the Connected Apps page (${absoluteUrl('/data/connected-apps')}), or add the ` +
		`file in the app themselves.`
	);
}

/**
 * Mint a link for putting one file on one entry.
 *
 * Everything this checks is checked again at the far end, and deliberately: the
 * grant is signed, not stored, so the endpoint cannot assume the world still
 * looks the way it did when the link was made. What this buys is the refusal
 * arriving in the conversation, where the agent can act on it, rather than
 * fifteen minutes later in an HTTP status it may not read.
 */
export async function requestFileUpload(args: Args, key: VerifiedMcpKey): Promise<ToolResult> {
	if (!putsFilesDirectly(key.scope)) return fail(noDirectFiles('attach anything'));

	const applicationId = argInt(args, 'application_id');
	if (applicationId === null) {
		return fail('application_id is required. Call list_applications to find it.');
	}
	const recordId = argInt(args, 'entry_id');
	if (recordId === null) {
		return fail('entry_id is required. Call read_application for the ids on its log.');
	}

	const filename = typeof args.filename === 'string' ? args.filename.trim() : '';
	if (!filename) return fail('filename is required, with its extension.');
	// A name that walks out of the uploads directory, or arrives without the
	// extension the store types it by. Checked here rather than only at the far
	// end so the agent can fix it while it still has the file in hand.
	if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
		return fail('filename must be a plain name, with no path in it.');
	}
	if (!isSupportedUpload(filename)) {
		return fail(
			`"${filename}" is not a type this stores. Accepted: ` +
				`${SUPPORTED_UPLOAD_EXTENSIONS.join(', ')}.`
		);
	}

	const application = await readProfileApplication(applicationId, key.profileId);
	if (!application) {
		return fail(
			`There is no application ${applicationId} on this profile. Call ` +
				`list_applications for the current ids.`
		);
	}

	const record = await findAttachableRecord(recordId, applicationId);
	if (!record) {
		return fail(
			`There is no entry ${recordId} on application ${applicationId}. Call ` +
				`read_application for the ids on its log.`
		);
	}
	if (record.hasFile) {
		return fail(
			`Entry ${recordId} ("${record.title}") already has a file, and a file cannot ` +
				`be replaced once attached. Add a new entry for the new file.`
		);
	}

	const grant = signUploadGrant(
		{ keyId: key.keyId, profileId: key.profileId, applicationId, recordId },
		filename
	);
	const base = getEnv('SJS_APP_URL_HOST', 'http://localhost:5173').replace(/\/$/, '');
	const uploadUrl = `${base}/api/mcp/upload?grant=${encodeURIComponent(grant)}`;

	return ok(
		`Ready for "${filename}" on entry ${recordId} ("${record.title}").\n\n` +
			`PUT the raw bytes to:\n${uploadUrl}\n\n` +
			`No authorization header is needed: the link carries the permission, so keep ` +
			`it to yourself until it is used. It is good for ${Math.round(GRANT_MAX_AGE_MS / 60000)} ` +
			`minutes, once, up to ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB. The reply ` +
			`will say whether any text could be read out of it.`,
		{
			upload_url: uploadUrl,
			method: 'PUT',
			expires_in_seconds: Math.round(GRANT_MAX_AGE_MS / 1000),
			max_bytes: MAX_UPLOAD_BYTES,
			entry_id: recordId,
			filename
		}
	);
}

export async function requestImageUpload(args: Args, key: VerifiedMcpKey): Promise<ToolResult> {
	if (!putsFilesDirectly(key.scope)) return fail(noDirectFiles('upload a picture'));

	const filename = typeof args.filename === 'string' ? args.filename.trim() : '';
	if (!filename) return fail('filename is required, with its extension.');
	if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
		return fail('filename must be a plain name, with no path in it.');
	}

	const kind = args.kind === undefined || args.kind === null ? 'other' : String(args.kind);
	if (!isMediaKind(kind)) return fail(`kind must be one of: photo, banner, logo, icon, other.`);

	const grant = signMediaGrant(
		{ keyId: key.keyId, profileId: key.profileId, kind, fileId: randomUUID() },
		filename
	);
	const uploadUrl = absoluteUrl(`/api/mcp/upload?grant=${encodeURIComponent(grant)}`);

	return ok(
		`Ready for "${filename}", into their media library.\n\n` +
			`PUT the raw bytes to:\n${uploadUrl}\n\n` +
			`No authorization header is needed: the link carries the permission, so keep ` +
			`it to yourself until it is used. It is good for ${Math.round(GRANT_MAX_AGE_MS / 60000)} ` +
			`minutes, once, up to ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB. The reply ` +
			`carries the picture's media_id, which the screenshot and logo tools take.`,
		{
			upload_url: uploadUrl,
			method: 'PUT',
			expires_in_seconds: Math.round(GRANT_MAX_AGE_MS / 1000),
			max_bytes: MAX_UPLOAD_BYTES,
			filename,
			kind
		}
	);
}

export async function requestJobsUpload(args: Args, key: VerifiedMcpKey): Promise<ToolResult> {
	if (key.scope === 'read') {
		return fail(
			`This key is read-only, so it cannot upload anything. Its scope is set on ` +
				`the applicant's MCP keys page.`
		);
	}

	const filename = typeof args.filename === 'string' ? args.filename.trim() : '';
	if (!filename) return fail('filename is required, with its extension.');
	if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
		return fail('filename must be a plain name, with no path in it.');
	}

	const uploadId = randomUUID();
	const grant = signJobsGrant({ keyId: key.keyId, profileId: key.profileId, uploadId }, filename);
	const uploadUrl = absoluteUrl(`/api/mcp/upload?grant=${encodeURIComponent(grant)}`);

	return ok(
		`Ready for "${filename}".\n\n` +
			`PUT the raw bytes to:\n${uploadUrl}\n\n` +
			`No authorization header is needed: the link carries the permission, so keep ` +
			`it to yourself until it is used. It is good for ${Math.round(GRANT_MAX_AGE_MS / 60000)} ` +
			`minutes, once, up to ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB. Then call ` +
			`add_jobs with jobs_upload_id "${uploadId}".`,
		{
			upload_url: uploadUrl,
			method: 'PUT',
			expires_in_seconds: Math.round(GRANT_MAX_AGE_MS / 1000),
			max_bytes: MAX_UPLOAD_BYTES,
			filename,
			upload_id: uploadId
		}
	);
}

/**
 * The image `set_up_browser` runs. `:beta` until a stable sjs-browser release
 * carries `enrol.sh` (first in v1.0.7-beta.4): `:latest` moves only when a
 * stable release is promoted, and an image without `enrol.sh` cannot start
 * from a token. Back to `:latest`, the tag the My Devices page names, then.
 */
const SJS_BROWSER_IMAGE = 'ghcr.io/smartjobseeker/sjs-browser:beta';

/** Single-quoted for a POSIX shell, so a device name cannot break the command. */
function shellQuote(value: string): string {
	return `'${value.replaceAll("'", `'\\''`)}'`;
}

export async function setUpBrowser(args: Args, key: VerifiedMcpKey): Promise<ToolResult> {
	if (key.scope === 'read') {
		return fail(
			`This key is read-only, so it cannot set up a device. The user can change its ` +
				`scope on the Connected Apps page, or make a device key on the My ` +
				`Devices page (${absoluteUrl('/jobs/import/devices')}) and run the container ` +
				`with it.`
		);
	}
	if (args.kind !== 'docker') {
		return fail(
			`Only "docker" can be set up from here. The desktop app is installed from the ` +
				`My Devices page: ${absoluteUrl('/jobs/import/devices')}.`
		);
	}

	const rawName = typeof args.name === 'string' ? args.name.trim() : '';
	// eslint-disable-next-line no-control-regex -- a name is one line of plain text
	const name = (rawName.replace(/[\u0000-\u001f\u007f]/g, ' ') || 'Docker browser').slice(
		0,
		DEVICE_NAME_MAX
	);

	const token = signEnrolGrant({ keyId: key.keyId, userId: key.userId, name });
	const appUrl = absoluteUrl('');
	const tunnelUrl = `${appUrl.replace(/^http/, 'ws')}/tunnel`;
	const enrolUrl = absoluteUrl('/api/mcp/device-enrol');
	const minutes = Math.round(ENROL_MAX_AGE_MS / 60000);
	// Where the browser says it is: the person's time zone and languages, not
	// a container's UTC and en-US (sjs-browser-locale.ts).
	const localeEnv = deviceLocaleEnv(await deviceLocaleFor(key.userId, key.profileId));

	const run = [
		`docker run -d --name sjs-browser --restart unless-stopped \\`,
		`  --shm-size 512m -v sjs_chrome_data:/data \\`,
		`  -e SJS_SERVER_URL=${shellQuote(tunnelUrl)} \\`,
		`  -e SJS_ENROL_URL=${shellQuote(enrolUrl)} \\`,
		`  -e SJS_ENROL_TOKEN=${shellQuote(token)} \\`,
		...Object.entries(localeEnv).map(([name, value]) => `  -e ${name}=${shellQuote(value)} \\`),
		`  ${SJS_BROWSER_IMAGE}`
	].join('\n');
	const localeNote = localeEnv.TZ
		? ''
		: `The command has no time zone, as the app does not know the user's: add ` +
			`-e TZ='<zone>' with this machine's own (timedatectl, or /etc/timezone), ` +
			`so the browser does not report UTC.\n\n`;

	return ok(
		`Ready to set up "${name}" as a Docker browser device.\n\n` +
			`First check that Docker runs here (docker info) and that no container named ` +
			`sjs-browser exists already (docker ps -a --filter name=sjs-browser). If one does, ` +
			`ask the user before replacing it: it may be their working device. Check for a ` +
			`volume named sjs_chrome_data too (docker volume ls --filter name=sjs_chrome_data): ` +
			`a container started on one keeps the device key an earlier install left in it ` +
			`and ignores the token, so ask the user before removing it or pick another ` +
			`volume name.\n\n` +
			`Then run:\n\ndocker pull ${SJS_BROWSER_IMAGE}\n\n${run}\n\n` +
			localeNote +
			`On its first start the container trades the token for its own device key and ` +
			`keeps it in its volume, so later starts need no token. The token is good for ` +
			`${minutes} minutes, once. The device then waits: tell the user to confirm it on ` +
			`${absoluteUrl('/jobs/import/devices')}, which only they can do, and it connects ` +
			`within a minute or so. list_devices says whether it is waiting or connected, and ` +
			`docker logs sjs-browser shows what it is doing.\n\n` +
			`If the container stops with "SJS_API_TOKEN is required", the image is older than ` +
			`enrolment tokens: pull it again. If it says the token was already used, the ` +
			`volume was emptied; call this tool again for a new token.\n\n` +
			`The token is a credential until it is used: do not write it anywhere but the ` +
			`command.`,
		{
			kind: 'docker',
			name,
			image: SJS_BROWSER_IMAGE,
			commands: [`docker pull ${SJS_BROWSER_IMAGE}`, run],
			env: {
				SJS_SERVER_URL: tunnelUrl,
				SJS_ENROL_URL: enrolUrl,
				SJS_ENROL_TOKEN: token,
				...localeEnv
			},
			expires_in_seconds: Math.round(ENROL_MAX_AGE_MS / 1000),
			devices_page: absoluteUrl('/jobs/import/devices')
		}
	);
}

export async function listDevices(key: VerifiedMcpKey): Promise<ToolResult> {
	// Its tool is not in a read key's list, and naming it anyway gets no further.
	if (key.scope === 'read') {
		return fail(`This key is read-only, so it cannot list the user's devices.`);
	}
	const [keys, status] = await Promise.all([
		listApiKeys(key.userId),
		fetchUserSjsBrowserStatus(key.userId)
	]);
	const live = new Map(status.devices.map((d) => [d.apiKeyId, d]));
	const devices = keys.map((k) => {
		const d = live.get(k.id);
		return {
			name: k.name,
			connected: !!d,
			waiting_for_confirmation: k.awaits_confirmation,
			revoked: k.revoked && !k.awaits_confirmation,
			created: k.date_created?.toISOString() ?? null,
			last_used: k.last_used?.toISOString() ?? null,
			...(d ? { connected_at: d.connectedAt, client_version: d.clientVersion } : {})
		};
	});

	if (devices.length === 0) {
		return ok(`No browser devices yet, so no job import can run. set_up_browser sets one up.`, {
			devices
		});
	}
	const lines = devices.map(
		(d) =>
			`- ${d.name}: ${
				d.waiting_for_confirmation
					? `waiting for the user to confirm it on ${absoluteUrl('/jobs/import/devices')}`
					: d.revoked
						? 'revoked'
						: d.connected
							? `connected (v${d.client_version})`
							: 'not connected'
			}`
	);
	const note =
		status.status === 'unavailable'
			? `\n\nThe connection status could not be read just now (${status.status}).`
			: '';
	return ok(`Their browser devices:\n${lines.join('\n')}${note}`, { devices });
}
