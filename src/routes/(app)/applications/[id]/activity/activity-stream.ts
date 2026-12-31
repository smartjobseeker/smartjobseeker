/**
 * One entry of an application's activity stream, and how its parts are worded.
 */
import {
	faClipboardCheck,
	faCommentDots,
	faComments,
	faEnvelope,
	faFile,
	faFileImage,
	faFileLines,
	faFilePdf,
	faFileSignature,
	faFileWord,
	faHandshake,
	faMagnifyingGlass,
	faMicrophone,
	faNoteSticky,
	type IconDefinition
} from '@fortawesome/free-solid-svg-icons';
import { getContactRoleLabel } from '#lib/application-records.ts';
import { formatRoundWhen, getStatusLabel } from '#lib/application-status.ts';
import { formatBytes } from '#lib/media-library.ts';

/**
 * One row of the stream. Records and status transitions share an axis but not
 * a shape — a transition is context, not content — so they stay distinct
 * variants rather than being flattened into a lowest-common-denominator row.
 */
export type Entry =
	| {
			kind: 'record';
			id: string;
			at: Date | null;
			/** When it was written down, which can be long after it happened. */
			loggedAt: Date | null;
			record_type: string | null;
			title: string;
			content: string;
			/** What a long entry says, in a sentence the AI wrote from the whole of it. */
			gist: string | null;
			step: string | null;
			contacts: { name: string; role: string | null }[];
			fileId: string | null;
			/** The attached file as it was uploaded, for its own row on the card. */
			file: { name: string; type: string | null; size: number | null } | null;
			/** "pending" while the attached file is still being read. */
			extractionStatus: string;
	  }
	| {
			kind: 'status';
			id: string;
			at: Date | null;
			to_status: string;
			step: string | null;
			action: string | null;
			action_date: string | null;
			description: string | null;
	  };

/** An entry that is a record rather than a status change. */
export type RecordEntry = Extract<Entry, { kind: 'record' }>;
export type StatusEntry = Extract<Entry, { kind: 'status' }>;

export const toDate = (v: unknown): Date | null => {
	if (!v) return null;
	const d = v instanceof Date ? v : new Date(String(v));
	return isNaN(d.getTime()) ? null : d;
};

/** More than the two lines an entry gets, so the cut is the line clamp's. */
const PREVIEW_CHARS = 220;

export function preview(text: string): string {
	const flat = text.replace(/\s+/g, ' ').trim();
	return flat.length > PREVIEW_CHARS ? flat.slice(0, PREVIEW_CHARS).trimEnd() + '…' : flat;
}

/**
 * What an entry says, for its line in the timeline. A long one's gist, where
 * there is one: the opening of a transcript is its header, and tells nothing.
 */
export const entryLine = (e: RecordEntry) => e.gist ?? preview(e.content);

const typeIcons: Record<string, IconDefinition> = {
	message: faEnvelope,
	interview_recap: faComments,
	feedback: faCommentDots,
	assessment: faClipboardCheck,
	transcript: faMicrophone,
	offer: faHandshake,
	contract: faFileSignature,
	research: faMagnifyingGlass,
	note: faNoteSticky
};

export const typeIcon = (type: string | null) => typeIcons[type ?? 'note'] ?? faNoteSticky;

/**
 * Built in JS rather than markup because Svelte trims whitespace at a block
 * boundary: `{name}{#if role}\n · {label}{/if}` renders as "Anna Cooper·
 * Technical interviewer", losing the leading space. Joining here sidesteps
 * the rule entirely instead of fighting it with &nbsp;.
 */
export const contactLabel = (c: { name: string; role: string | null }) =>
	[c.name, c.role ? getContactRoleLabel(c.role) : ''].filter(Boolean).join(' · ');

export const personTitle = (p: { name: string; email: string | null; phone: string | null }) =>
	[p.name, p.email, p.phone].filter(Boolean).join(', ');

// An older row names the next action as it was picked; a newer one has none
// and carries the day its latest round was booked for instead.
export const stepLabel = (e: StatusEntry) =>
	[
		e.step,
		e.action ?? (e.action_date ? `booked for ${formatRoundWhen(e.action_date, null)}` : null)
	]
		.filter(Boolean)
		.join(' · ');

export const statusLabel = (e: StatusEntry) =>
	[getStatusLabel(e.to_status), stepLabel(e)].filter(Boolean).join(' · ');

export function fileIcon(type: string | null | undefined, name = '') {
	const ext = name.split('.').pop()?.toLowerCase() ?? '';
	if (type === 'application/pdf' || ext === 'pdf') return faFilePdf;
	if (type?.startsWith('image/')) return faFileImage;
	if (type?.includes('wordprocessingml') || type === 'application/msword' || ext === 'docx')
		return faFileWord;
	if (type?.startsWith('text/') || ['txt', 'md', 'eml', 'vtt', 'srt'].includes(ext))
		return faFileLines;
	return faFile;
}

/** "PDF · 1.2 MB": the extension reads better than a MIME type. */
export function fileFacts(name: string, size: number | null | undefined): string {
	const ext = name.includes('.') ? name.split('.').pop()!.toUpperCase() : '';
	return [ext, size ? formatBytes(size) : ''].filter(Boolean).join(' · ');
}

/** The numeric record id the actions expect, from the stream's prefixed key. */
export const rawId = (id: string) => id.slice(1);
