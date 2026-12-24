/**
 * Reading resume versions, documents and written texts.
 */
import { listLibraryVersions } from '#lib/server/profile/versions.ts';
import { versionDeleteImpact } from '#lib/server/profile/version-tags.ts';
import { readProfileApplication } from '#lib/server/applications/profile-applications.ts';
import { listProfileDocuments, readProfileDocument } from '#lib/server/documents/read.ts';
import {
	isTextKind,
	listProfileTexts,
	readProfileText,
	TEXT_KIND_NAMES,
	TEXT_KINDS
} from '#lib/server/texts/profile-texts.ts';
import { type ReadActor, type ToolResult, ok, type Args, argInt, fail } from './result';

/**
 * The library versions, with what deleting one would touch: an agent planning
 * a cleanup needs the entries tagged for one version alone before it proposes
 * the delete, not after.
 */
export async function listResumeVersions(key: ReadActor): Promise<ToolResult> {
	const versions = [];
	for (const version of await listLibraryVersions(key.profileId)) {
		const impact = await versionDeleteImpact(key.profileId, version.id);
		versions.push({
			id: version.id,
			name: version.name,
			slug: version.slug,
			public_resume: version.publicResume,
			public_cv: version.publicCv,
			base_resume: version.baseResume,
			base_cv: version.baseCv,
			built_on_it: impact?.builtOnIt ?? 0,
			sent_with: impact?.sentWith ?? 0,
			only_here: impact?.onlyHere ?? []
		});
	}
	if (versions.length === 0) {
		return ok('They have no resume versions yet: add_resume_version makes one.', { versions });
	}
	return ok(
		versions
			.map(
				(v) =>
					`- [${v.id}] ${v.name ?? v.slug} (slug "${v.slug}")` +
					`${v.public_resume ? ', public resume' : ''}${v.public_cv ? ', public CV' : ''}` +
					`${v.base_resume ? ', tailored resumes start here' : ''}` +
					`${v.base_cv ? ', tailored CVs start here' : ''}: ` +
					`${v.built_on_it} built on it, sent with ${v.sent_with} ` +
					`${v.sent_with === 1 ? 'application' : 'applications'}, ` +
					`${v.only_here.length} ${v.only_here.length === 1 ? 'entry' : 'entries'} tagged for it alone`
			)
			.join('\n'),
		{ versions }
	);
}

export async function listDocuments(args: Args, key: ReadActor): Promise<ToolResult> {
	const documents = await listProfileDocuments(key.profileId, {
		limit: argInt(args, 'limit') ?? undefined
	});

	if (documents.length === 0) {
		return ok('They have not added any documents to their profile.', { documents });
	}

	return ok(
		documents
			.map(
				(doc) =>
					`- [${doc.id}] ${doc.title ?? doc.filename ?? 'Untitled'} (${doc.kind}, ${doc.file_count} ` +
					`${doc.file_count === 1 ? 'file' : 'files'}, ${doc.total_chars} chars)` +
					`${doc.summary ? `\n      ${doc.summary}` : ''}`
			)
			.join('\n'),
		{ documents }
	);
}

export async function readDocument(args: Args, key: ReadActor): Promise<ToolResult> {
	const id = argInt(args, 'document_id');
	if (id === null) return fail('document_id is required. Call list_documents for the ids.');

	const doc = await readProfileDocument(id, key.profileId, {
		offset: argInt(args, 'offset') ?? 0,
		maxChars: key.sliceChars
	});
	if (!doc) {
		return fail(`There is no document ${id} on this profile. Call list_documents for the ids.`);
	}

	const more = doc.more
		? `\n\n[…${doc.offset + doc.returned_chars} of this document read. Call again with ` +
			`offset ${doc.offset + doc.returned_chars} for the rest.]`
		: '';

	return ok(
		`${doc.title ?? doc.filename ?? 'Untitled'} (${doc.kind}, ${doc.file_count} ` +
			`${doc.file_count === 1 ? 'file' : 'files'})` +
			`${doc.summary ? `\n\nSummary: ${doc.summary}` : ''}\n\n` +
			`${doc.text || '(nothing was extracted from this document)'}${more}`,
		{ document: doc }
	);
}

/** Narrowing helper, so the kind reaches the reader as its own type. */
function asTextKind(value: unknown) {
	return isTextKind(value) ? value : undefined;
}

/**
 * The texts an applicant drafts, listed.
 *
 * Not behind the documents read scope, and the line is where it always was:
 * that scope covers material the applicant COLLECTED — an employer's email, a
 * recruiter's brief, a transcript of somebody else talking. A cover letter is
 * their own writing about their own record, which is what a base `record` key
 * is for.
 */
export async function listTexts(args: Args, key: ReadActor): Promise<ToolResult> {
	const kind = asTextKind(args.kind);
	if (args.kind !== undefined && !kind) {
		return fail(`"${String(args.kind)}" is not a kind. One of: ${TEXT_KIND_NAMES.join(', ')}.`);
	}

	const applicationId = args.application_id === undefined ? null : argInt(args, 'application_id');
	if (args.application_id !== undefined && applicationId === null) {
		return fail('application_id must be the integer id from list_applications.');
	}

	// An application has letters and answers; stories, cheat sheets and posts belong to
	// the profile. Asking for one of those ON an application is a question with
	// no answer, and an empty list would read as "they have written none" — the
	// same empty-versus-never-looked confusion the activity manifest exists to
	// stop. Refused with what to ask instead.
	if (applicationId !== null && (kind === 'story' || kind === 'cheat_sheet' || kind === 'post')) {
		return fail(
			`A ${TEXT_KINDS[kind].noun} belongs to the applicant rather ` +
				`than to one application, so there are none "on" application ${applicationId}. ` +
				`Call list_texts with kind "${kind}" and no application_id.`
		);
	}

	// Scoped before the read rather than by it, so an application on somebody
	// else's profile answers "no such application" instead of an empty list that
	// reads as "they have written nothing".
	if (applicationId !== null) {
		const application = await readProfileApplication(applicationId, key.profileId);
		if (!application) {
			return fail(
				`There is no application ${applicationId} on this profile. Call ` +
					`list_applications for the current ids.`
			);
		}
	}

	const texts = await listProfileTexts(key.profileId, {
		kind,
		applicationId: applicationId ?? undefined,
		limit: argInt(args, 'limit') ?? undefined
	});

	if (texts.length === 0) {
		return ok(
			applicationId !== null
				? `Nothing has been written on application ${applicationId} yet.`
				: 'This applicant has not written any letters, answers, stories, cheat sheets or posts yet.',
			{ texts }
		);
	}

	return ok(
		texts
			.map(
				(text) =>
					`- [${text.kind} ${text.id}] ${text.label} — ${text.chars} chars, ` +
					`${text.versions} ${text.versions === 1 ? 'version' : 'versions'}` +
					(text.status && text.status !== 'empty' ? `, ${text.status}` : '') +
					(text.latest_is_current
						? ''
						: text.waiting
							? ', a newer version is waiting for the applicant'
							: text.status
								? ', a newer draft follows it'
								: ', newest version NOT taken yet') +
					(text.application_id === null ? '' : ` (application ${text.application_id})`)
			)
			.join('\n'),
		{ texts }
	);
}

export async function readText(args: Args, key: ReadActor): Promise<ToolResult> {
	const kind = asTextKind(args.kind);
	if (!kind) {
		return fail(
			`kind is required, as one of: ${TEXT_KIND_NAMES.join(', ')}. Call list_texts for ` +
				`what this applicant has.`
		);
	}

	const id = argInt(args, 'text_id');
	if (id === null) return fail('text_id is required. Call list_texts for the ids.');

	const text = await readProfileText(kind, id, key.profileId, {
		offset: argInt(args, 'offset') ?? 0,
		maxChars: key.sliceChars
	});
	if (!text) {
		return fail(
			`There is no ${kind} ${id} on this profile. Ids are per kind — call list_texts ` +
				`with kind "${kind}" for the ones you can use.`
		);
	}

	const more = text.more
		? `\n\n[…${text.offset + text.returned_chars} of this text read. Call again with ` +
			`offset ${text.offset + text.returned_chars} for the rest.]`
		: '';

	const trail = text.trail.length
		? `\n\nVersions, oldest first:\n` +
			text.trail
				.map(
					(entry) =>
						`  [${entry.version_id}] ${entry.at ?? 'undated'} ${entry.source}` +
						`${entry.chars ? ` — ${entry.chars} chars` : ' — no new text'}` +
						`${entry.final ? ', final' : ''}${entry.sent_on ? `, sent ${entry.sent_on}` : ''}` +
						`${entry.waiting ? ', not used by the applicant' : ''}` +
						`${entry.feedback ? `\n      note: ${entry.feedback}` : ''}`
				)
				.join('\n')
		: '\n\nNo versions recorded yet.';

	const waiting = text.latest_is_current
		? ''
		: text.waiting
			? `\n\nA newer version, ${text.latest_version_id}, is waiting for the applicant and is not ` +
				`the text above. Do not write another version on top of it.`
			: `\n\nThe text above is the newest VERSION, and it is not what the ${kind} holds — ` +
				(text.status
					? `the applicant marked or sent an earlier one, below.`
					: `the applicant has not taken it.`) +
				` Do not write another version on top of it.`;

	return ok(
		`${text.label}${text.application_id === null ? '' : ` (application ${text.application_id})`}` +
			`${text.prompt ? `\n\nThe question asked: ${text.prompt}` : ''}\n\n` +
			`${text.text || '(nothing written yet)'}${more}${waiting}${trail}`,
		{ text }
	);
}
