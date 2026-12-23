/**
 * Recording what happened on an application's timeline.
 */
import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { application_records, applications } from '#lib/server/db/schema.ts';
import {
	clampRecordTitle,
	deriveRecordTitle,
	getRecordTypeLabel,
	recordTypeValues,
	today
} from '#lib/application-records.ts';
import { entryStage, STAGE_COLUMNS } from '#lib/server/applications/status.ts';
import { deriveRecordMetadata } from '../record-derivation';
import { summarizeApplication } from '../application-summary';
import type { CapabilityDef, CapabilityActor } from './types';
import { resolveApplicationTarget, ownsApplication } from './applications';

/* ------------------------------------------------------------------ *
 * add_activity_record
 * ------------------------------------------------------------------ */

/** How much of the chronology the model sees, so it doesn't re-log what's there. */
/** Names listed per entry before the rest are left to read_activity_entry. */
const CONTACTS_SHOWN = 4;

/**
 * The people named on one entry, as written. Not deduped against other entries
 * and not normalised: two spellings of one person stay two, because collapsing
 * them is a guess this renderer has no basis for making.
 */
function namesFromContacts(contacts: unknown): string[] {
	if (!Array.isArray(contacts)) return [];
	const out: string[] = [];
	for (const c of contacts as Array<{ name?: unknown; role?: unknown }>) {
		const name = typeof c?.name === 'string' ? c.name.trim() : '';
		if (!name || out.some((n) => n.startsWith(name))) continue;
		const role = typeof c?.role === 'string' && c.role.trim() ? ` (${c.role.trim()})` : '';
		out.push(`${name}${role}`);
	}
	return out;
}

const RECENT_ENTRIES_SHOWN = 12;

/**
 * Write down something the user mentioned in conversation, as an entry on the
 * application's Activity tab.
 *
 * ## Why this writes an entry and not a detail
 *
 * The overview's "Worth remembering" list (`applications.context_details`) is a
 * PROJECTION of the entries, not a store. Every summarisation replaces it
 * wholesale, which is exactly what stops a superseded salary figure living on
 * beside the one that replaced it. So a detail written straight into that column
 * would survive until the next entry the user added and then disappear, with
 * nothing anywhere to say where it went — a bug that would present as the
 * assistant lying about having saved something.
 *
 * Writing at the source instead makes every consumer correct from one write:
 * derivation types the entry and pulls out who was involved, the summariser
 * re-reads the chronology, details are re-extracted with a real entry behind
 * them so the card's "source" link resolves, offer terms update if what they
 * mentioned was an offer, and the comparison spine picks it up. The alternative
 * is four writes and a consistency problem.
 *
 * ## Why it is proposed and not just written
 *
 * Every capability here is proposed — but this one would be the tempting
 * exception, because "just remember that for me" sounds like an instruction
 * rather than an edit. It isn't one. An entry is evidence: the summariser reads
 * it as something that happened, the details card cites it as a source, and the
 * spine counts it as contact with the employer. A half-heard "I think they said
 * maybe hybrid?" entering that store unreviewed is indistinguishable, later,
 * from an offer letter the user pasted in verbatim — and the whole reason the
 * details card carries "source" links is so a fact on the overview page can be
 * traced to something the user vouched for.
 *
 * ## Why it can be undone
 *
 * The undo removes the entry, which is the add's reverse, not the general
 * delete the registry refuses: it is the one row this write made, and it is
 * refused once anything of the applicant's hangs off it (an edit, an
 * attachment), on the same grounds as the profile adds. Without it an entry
 * logged by an agent could only come off the timeline from the Activity tab,
 * and nothing that wanted to write one without a click could offer an Undo
 * beside it (planning/LOG-AS-YOU-GO.md).
 */
export const addActivityRecord: CapabilityDef = {
	title: 'Add an entry to the activity log',
	resolve: resolveApplicationTarget,
	authorize: ownsApplication,
	// Not a diff — there is no row yet. What the model needs instead is the
	// chronology it is about to add to, so it can tell "they told me something
	// new" from "they are referring to the interview already logged on Tuesday".
	current: async (target) => {
		const recent = await db.query.application_records.findMany({
			where: eq(application_records.application_id, target.id),
			columns: {
				id: true,
				record_type: true,
				title: true,
				event_date: true,
				contacts: true
			},
			orderBy: [desc(application_records.event_date), desc(application_records.date_created)],
			limit: RECENT_ENTRIES_SHOWN
		});
		return {
			// The id leads, because it is the handle: an MCP caller reads this list
			// and then asks for one entry's text by number. It costs a few characters
			// in the chat's prompt, where nothing addresses an entry by id — worth it
			// against rendering the same chronology twice in two formats.
			//
			// The names ride along for the same reason the id does: they are already
			// extracted, and without them the only way to answer "who did I speak to"
			// is to fetch each entry's full text and find them again in the prose.
			// Measured on a signed contract: 2,456 characters pulled back to recover
			// two names sitting in a column. Titles are capped for the same reason
			// the entry list is.
			recent_entries: recent.map((r) => {
				const who = namesFromContacts(r.contacts).slice(0, CONTACTS_SHOWN);
				return (
					`[${r.id}] ${r.event_date ?? 'undated'} — ${getRecordTypeLabel(r.record_type)}: ${r.title}` +
					(who.length > 0 ? ` · ${who.join(', ')}` : '')
				);
			})
		};
	},
	// Prefixed, because buildProposalSchema merges every live capability's fields
	// into one object for the provider and a collision would land one
	// capability's value in another's payload. `title` and `date_posted` are
	// already taken by the job.
	fields: {
		entry_content: 'string',
		entry_type: 'string',
		entry_title: 'string',
		entry_date: 'string'
	},
	contract: `The user sometimes tells you things about an application that are
nowhere in it yet — what a recruiter said on the phone, a number that came up, a
condition mentioned in passing. You may propose writing that down as an entry on
the activity log.

Whether an entry is logged at once or waits for their click is decided after you
answer, and the card under your reply says which. So never say you have logged
it and never ask them to apply it: call it the entry below.

This is how a fact reaches the rest of the application. An applied entry is
re-read by the summariser, so it updates "Where this stands", the details on the
overview page and the offer terms, all by itself. You do not need to — and
cannot — propose those separately.

Fields:
- "entry_content" is the entry itself and is REQUIRED — a proposal without it is
  discarded. Write what the user told you, in their terms, as a short factual
  note. Not your advice about it, not a summary of your own reply.
- "entry_type" is one of: ${recordTypeValues.join(', ')}. Pick "note" when the
  user is relaying something themselves, "message" or "feedback" when they are
  quoting the employer, "offer" only for actual offered terms.
- "entry_title" is a short scannable line naming what happened, well under 120
  characters ("Recruiter call — team and on-call"). Always give one: without it
  the title falls back to the content's first line, which for a one-paragraph
  entry is the entry repeated back with an ellipsis.
- "entry_date" is YYYY-MM-DD and means WHEN IT HAPPENED, not today. If they say
  "they called on Tuesday", resolve it and say in your reply which date you
  used, so a wrong guess is visible and correctable. Omit it for today.

When to propose one:
- They state a fact about this application that is not already in the chronology
  shown below.
- They confirm something you asked about.

When NOT to propose one:
- They are speculating, or thinking out loud, or asking what they should do.
  A possibility is not an event, and the log is for what happened.
- The fact is already in the chronology shown below.
- It is your own suggestion. You may write down what they told you; you may not
  write down what you told them.

One entry per thing that happened. Two unrelated facts in one message are two
proposals, not one entry with both in it — the user may want to keep one and
drop the other, and an entry is also the unit the chronology is read in.`,
	renderState: (current) => {
		const recent = (current.recent_entries as string[] | undefined) ?? [];
		return recent.length > 0
			? `Already logged, most recent first. Do not propose an entry that repeats one of these:\n\n${recent
					.map((line) => `  - ${line}`)
					.join('\n')}`
			: 'Nothing is logged on this application yet.';
	},
	validate: (fields) => {
		const content = fields.entry_content;
		if (typeof content !== 'string' || content.trim() === '') {
			return { ok: false, error: 'The entry has no content' };
		}
		const type = fields.entry_type;
		if (type !== undefined && type !== null && !recordTypeValues.includes(String(type))) {
			return { ok: false, error: `"${String(type)}" is not an entry type` };
		}
		const date = fields.entry_date;
		if (date !== undefined && date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
			return { ok: false, error: 'entry_date must be a YYYY-MM-DD date' };
		}
		return { ok: true };
	},
	apply: async (target, fields) => {
		// authorize() has already confirmed the row and its owner; this re-reads it
		// for the two values the insert needs and the proposal cannot carry.
		const app = await db.query.applications.findFirst({
			where: eq(applications.id, target.id),
			columns: { profile_id: true, ...STAGE_COLUMNS }
		});
		if (!app?.profile_id) throw new Error('Application has no profile');

		const content = String(fields.entry_content);
		const proposedTitle = typeof fields.entry_title === 'string' ? fields.entry_title.trim() : '';
		const title = proposedTitle ? clampRecordTitle(proposedTitle) : deriveRecordTitle(content);

		const [created] = await db
			.insert(application_records)
			.values({
				application_id: target.id,
				record_type: typeof fields.entry_type === 'string' ? fields.entry_type : 'note',
				title,
				content,
				// The stage the application is in now, same as the composer: things are
				// logged as they happen, and this is free and right more often than a
				// guess would be.
				step: entryStage(app),
				event_date: typeof fields.entry_date === 'string' ? fields.entry_date : today(),
				extraction_status: 'none',
				date_created: new Date()
			})
			.returning({ id: application_records.id });

		// The same two passes the composer runs, in the same order and for the same
		// reasons: derivation fills what the proposal left to it, and the summariser
		// runs after it so the digest reads the derived entry rather than the
		// write-time fallbacks. Both are best-effort by construction, so a failure
		// in either leaves the entry written and visible.
		//
		// What the proposal DID carry is passed as decided. The row is new, so to
		// derivation it looks like a composer entry full of fallbacks, and it used
		// to replace them: an entry applied from a card titled "Werknotitie: …"
		// reached the timeline retitled in English. The card is what was approved.
		await deriveRecordMetadata(created.id, app.profile_id, {
			decided: {
				title: !!proposedTitle,
				record_type: typeof fields.entry_type === 'string',
				event_date: typeof fields.entry_date === 'string'
			}
		});
		await summarizeApplication(target.id, app.profile_id);

		// The entry, not the application it was filed under. The target this was
		// called with names the application, which is the right thing to authorize
		// against and the wrong thing to call the change.
		return { id: created.id, label: title };
	},

	// The logged target is the entry (see `apply`'s return), and `authorize`
	// checks an application id, so the undo asks about the entry's application.
	authorizeRevert: async (target, actor) => (await ownedEntry(target.id, actor)) !== null,

	/**
	 * Take a logged entry back off the timeline: the row, then the summary it fed.
	 *
	 * The same two steps as the Activity tab's delete, the only other way an entry
	 * leaves, and for the same reason: the overview's details, offer terms and
	 * "where this stands" are a projection of the entries, so the summariser has
	 * to run again or a detail goes on citing an entry that is gone.
	 *
	 * Only while it is still the entry that was written. `date_updated` stays
	 * null until a person edits it (derivation and extraction never set it), and
	 * an attachment arrives as `file_id`; either means the row now holds work the
	 * applicant did. Asked again in the delete itself, so an edit landing between
	 * the read and the write is not taken with it.
	 */
	revert: async (target, _previous, actor) => {
		const byHand = "Delete it from the application's Activity tab instead.";
		const entry = await ownedEntry(target.id, actor);
		if (!entry) throw new Error('That entry is no longer on the timeline.');
		if (entry.date_updated) {
			throw new Error(
				'This entry has been edited since it was logged, and undoing the log would ' +
					`delete it along with that edit. ${byHand}`
			);
		}
		if (entry.file_id) {
			throw new Error(
				'This entry has a file attached now, and undoing the log would take the ' +
					`file off the timeline with it. ${byHand}`
			);
		}

		const deleted = await db
			.delete(application_records)
			.where(
				and(
					eq(application_records.id, entry.id),
					isNull(application_records.date_updated),
					isNull(application_records.file_id)
				)
			)
			.returning({ id: application_records.id });
		if (deleted.length === 0) {
			throw new Error(`This entry changed while it was being undone. ${byHand}`);
		}

		await summarizeApplication(entry.application_id, actor.profileId);
	}
};

/**
 * A timeline entry, if it is still there and sits on one of this profile's
 * applications. Entries carry no profile of their own, so ownership is the
 * application's, the way `readOwnedRow` answers it for a profile row.
 */
async function ownedEntry(id: number, actor: CapabilityActor) {
	const entry = await db.query.application_records.findFirst({
		where: eq(application_records.id, id),
		columns: { id: true, application_id: true, date_updated: true, file_id: true },
		with: { application: { columns: { profile_id: true } } }
	});
	return entry && entry.application?.profile_id === actor.profileId ? entry : null;
}
