/**
 * The tools that hand out an upload link, and those for the import browser.
 */
import { MEDIA_KINDS } from '#lib/media-library.ts';
import { REQUEST_UPLOAD_TOOL, UPLOAD_KIND_NAMES, UPLOAD_KINDS } from '../upload-kinds';
import { type McpTool, PROFILE_ID_PROPERTY } from './types';

/**
 * The name of the one write-side tool that is not a capability.
 *
 * It writes nothing itself — it hands back a URL, and the bytes that follow are
 * written by `/api/mcp/upload`. That is why it is not in the registry: there is
 * no row to diff, no field to overwrite, and nothing for a tier to grade. The
 * write it enables is additive (a null `file_id` becomes a file) and is graded
 * where it happens.
 */
export const UPLOAD_TOOL = UPLOAD_KINDS.activity_file;

export const uploadTool: McpTool = {
	name: UPLOAD_TOOL,
	description: `Get a link for putting a FILE on an activity entry — a PDF, a
screenshot, an email, a signed contract.

Do not try to send the file to this server as text. A tool argument is paid for
in the model's own context, so a scanned document would cost more tokens than
fits in one, and would arrive as base64 nobody can read. This tool exists so the
bytes never pass through you at all.

Three steps:
1. Add the entry first with add_activity_record, and keep the id it returns.
2. Call this with that "entry_id" and the "filename" you will send.
3. PUT the file's bytes to the "upload_url" this returns, as the raw body —
   not multipart, not base64, not JSON. Any HTTP client can do it; with curl it
   is: curl -X PUT --data-binary @<path> "<upload_url>"
   The link carries the permission, so no key or authorization header goes
   with it.

The link is good for 15 minutes, for that one entry, once. An entry that already
has a file will not take another — add a new entry for a new file. Attaching a
file does not replace what the entry says: the text is read out of the file and
added to it, so an entry with a note already on it keeps the note.

If the reply says the file could not be read, that is normal for a photograph or
a scan with no text layer. The file is attached and downloadable; there was
simply no text in it to extract.`,
	inputSchema: {
		type: 'object',
		properties: {
			profile_id: PROFILE_ID_PROPERTY,
			application_id: {
				type: 'integer',
				description: 'Which application, by the id returned from list_applications.'
			},
			entry_id: {
				type: 'integer',
				description:
					'Which activity entry the file goes on, by the bracketed id in ' +
					'read_application. It must not already have a file.'
			},
			filename: {
				type: 'string',
				description:
					'The name to store it under, WITH its extension — the extension decides ' +
					'how the file is typed and how its text is read, and it is signed into ' +
					'the link, so the bytes you send must match it.'
			}
		},
		required: ['profile_id', 'application_id', 'entry_id', 'filename'],
		additionalProperties: false
	},
	annotations: {
		title: 'Get a file-upload link',
		readOnlyHint: false,
		// It writes nothing on its own, and asking twice returns another link to
		// the same slot rather than a second attachment.
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	}
};

/**
 * The second write-side tool that is not a capability, for the same reason as
 * the first: it hands back a URL, and `/api/mcp/upload` writes the picture.
 * What it writes is a library picture nothing shows yet, so there is nothing
 * to grade; the verb that puts it on a project is graded as it runs.
 */
export const IMAGE_UPLOAD_TOOL = UPLOAD_KINDS.picture;

export const imageUploadTool: McpTool = {
	name: IMAGE_UPLOAD_TOOL,
	description: `Get a link for putting a PICTURE into the applicant's media library, to use
as a project's screenshot or logo.

Three steps:
1. Call this with the "filename" you will send.
2. PUT the file's bytes to the "upload_url" this returns, as the raw body:
   curl -X PUT --data-binary @<path> "<upload_url>"
   The link carries the permission, so no key or authorization header goes
   with it.
3. The reply carries the picture's "media_id". Nothing shows it yet: pass that
   to add_side_project_screenshot or add_work_experience_project_screenshot,
   or to set_side_project_logo or set_work_experience_project_logo.

The link is good for 15 minutes, once, up to 10MB. JPEG, PNG, WebP, GIF, SVG,
AVIF and TIFF are taken; HEIC is not, so convert one first. The file's name without its extension becomes
the picture's name in the library, which is its description for screen
readers, so name it for what it shows.`,
	inputSchema: {
		type: 'object',
		properties: {
			profile_id: PROFILE_ID_PROPERTY,
			filename: {
				type: 'string',
				description:
					'The name to store it under, with its extension. The part before the ' +
					'extension becomes its name in the library.'
			},
			kind: {
				type: 'string',
				enum: [...MEDIA_KINDS],
				description:
					'How the library files it: "logo" for a logo, "other" (the default) for ' +
					'a screenshot.'
			}
		},
		required: ['profile_id', 'filename'],
		additionalProperties: false
	},
	annotations: {
		title: 'Get an image-upload link',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	}
};

/**
 * The third write-side tool that is not a capability: a link for a file of job
 * postings, which `add_jobs` reads when the agent names it. The upload writes
 * nothing anybody sees, so there is nothing to grade; `add_jobs` is graded
 * when it runs.
 */
export const JOBS_UPLOAD_TOOL = UPLOAD_KINDS.jobs;

export const jobsUploadTool: McpTool = {
	name: JOBS_UPLOAD_TOOL,
	description: `Get a link for a FILE of job postings, for add_jobs to read: a recruiter's
spreadsheet (CSV, TSV, XLSX), a PDF or Word document, a mail (.eml), a saved
web page or JSON. For postings you hold as text, send them to add_jobs as
"jobs_text" instead.

Three steps:
1. Call this with the "filename" you will send.
2. PUT the file's bytes to the "upload_url" this returns, as the raw body:
   curl -X PUT --data-binary @<path> "<upload_url>"
   The link carries the permission, so no key or authorization header goes
   with it.
3. Call add_jobs with "jobs_upload_id" set to the "upload_id" here. Nothing
   is added until then.

The link is good for 15 minutes, once, up to 10MB. An upload is read once,
and one no call reads is removed after a day.`,
	inputSchema: {
		type: 'object',
		properties: {
			profile_id: PROFILE_ID_PROPERTY,
			filename: {
				type: 'string',
				description:
					"The file's name WITH its extension: the extension decides how it is read, " +
					'and it is signed into the link.'
			}
		},
		required: ['profile_id', 'filename'],
		additionalProperties: false
	},
	annotations: {
		title: 'Get a link for a file of job postings',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	}
};

/**
 * The three above as one, which is what the generic list has.
 *
 * Written out rather than built from theirs: they share their steps and differ
 * in what comes before and after, so said once each is shorter than any fold.
 * `picture_kind` is the picture tool's own `kind`, which this one's took.
 */
export const requestUploadTool: McpTool = {
	name: REQUEST_UPLOAD_TOOL,
	description: `Get a link for sending a FILE, so its bytes never pass through you. Do not try
to send a file to this server as text or base64: a tool argument is paid for in
your own context.

"kind" is what the file is for:
- "activity_file": a PDF, screenshot, email or contract on an activity entry.
  Add the entry first with add_activity_record, and give the "entry_id" it
  returns and its "application_id". An entry that already has a file will not
  take another: add a new entry for a new file. The text is read out of the
  file and added to what the entry says. A photograph or a scan often has none,
  and is attached all the same.
- "picture": a picture for the applicant's media library, to use as a project's
  screenshot or logo. JPEG, PNG, WebP, GIF, SVG, AVIF and TIFF are taken; HEIC
  is not, so convert one first. The reply to the upload carries a "media_id",
  and nothing shows the picture until add_screenshot or set_logo is given it.
- "jobs": a file of job postings for add_jobs to read: a spreadsheet (CSV, TSV,
  XLSX), a PDF or Word document, a mail (.eml), a saved web page or JSON. Call
  add_jobs with "jobs_upload_id" set to the "upload_id" this returns; nothing is
  added until then, and an upload no call reads is removed after a day. Send
  postings you hold as text to add_jobs as "jobs_text" instead.

The first two are stored as they arrive, so they take a key that may add things
directly. One that asks first gets only the link for "jobs".

Then PUT the file's bytes to the "upload_url" this returns, as the raw body, not
multipart, base64 or JSON: curl -X PUT --data-binary @<path> "<upload_url>"
The link carries the permission, so no key or authorization header goes with it.
It is good for 15 minutes, once, up to 10MB.`,
	inputSchema: {
		type: 'object',
		properties: {
			profile_id: PROFILE_ID_PROPERTY,
			kind: {
				type: 'string',
				enum: UPLOAD_KIND_NAMES,
				description: 'What the file is for.'
			},
			filename: {
				type: 'string',
				description:
					'The name to store it under, WITH its extension: the extension decides how ' +
					'the file is read, and it is signed into the link. A picture is called ' +
					'this in the library, less the extension, and screen readers read it out, ' +
					'so name it for what it shows.'
			},
			application_id: {
				type: 'integer',
				description:
					'For an "activity_file": which application, by the id list_applications returns.'
			},
			entry_id: {
				type: 'integer',
				description:
					'For an "activity_file": which activity entry, by the bracketed id in read_application.'
			},
			picture_kind: {
				type: 'string',
				enum: [...MEDIA_KINDS],
				description:
					'For a "picture": how the library files it, "logo" for a logo and "other" ' +
					'(the default) for a screenshot.'
			}
		},
		required: ['profile_id', 'kind', 'filename'],
		additionalProperties: false
	},
	annotations: {
		title: 'Get an upload link',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	}
};

/**
 * Two tools about the account's browser devices rather than the profile: an
 * agent with a shell sets one up, then checks that it connected
 * (`planning/AGENT-DEVICE-SETUP.md`). A device is the user's, not the
 * profile's, so neither changes anything an approval in the app would cover.
 * A propose key may set one up: the approval is the user's, of the agent's
 * command on their own machine (`device-enrolment.ts`). A read key never sees
 * these tools.
 */
export const SET_UP_BROWSER_TOOL = 'set_up_browser';
export const LIST_DEVICES_TOOL = 'list_devices';

export const setUpBrowserTool: McpTool = {
	name: SET_UP_BROWSER_TOOL,
	description: `Set up the browser device that job imports run through, on a machine you have a
shell on: this one, or a home server you reach over ssh. Smart Job Seeker
searches job platforms from a browser on the user's own device, so until one
is connected no job import can run.

"kind" is "docker", the sjs-browser container: any machine with Docker that
stays on (a home server, a NAS, a desktop). The desktop app is not set up this
way yet; the user installs it from the My Devices page.

This returns the commands to run. They carry a one-time enrolment token, which
the container trades for its own device key on its first start: no key
passes through this conversation. The token is good for an hour, once. Show
the user the commands before you run them. The device then waits until they
confirm it on the My Devices page; list_devices shows whether they did.`,
	inputSchema: {
		type: 'object',
		properties: {
			profile_id: PROFILE_ID_PROPERTY,
			kind: {
				type: 'string',
				enum: ['docker'],
				description: 'What to set up. Only "docker" for now.'
			},
			name: {
				type: 'string',
				description:
					'What the device is called on the My Devices page, e.g. "Home server". ' +
					'Defaults to "Docker browser".'
			}
		},
		required: ['profile_id', 'kind'],
		additionalProperties: false
	},
	annotations: {
		title: 'Set up a browser device',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false
	}
};

export const listDevicesTool: McpTool = {
	name: LIST_DEVICES_TOOL,
	description: `The user's browser devices (the desktop app or the sjs-browser container), and
which of them are connected now. A device set up a moment ago appears once
its container has started and traded its token, usually within a minute of
the image being pulled.`,
	inputSchema: {
		type: 'object',
		properties: { profile_id: PROFILE_ID_PROPERTY },
		required: ['profile_id'],
		additionalProperties: false
	},
	annotations: {
		title: 'List browser devices',
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	}
};
