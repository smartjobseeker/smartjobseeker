/** How one entry of a conversation is named and dated. */
import { page } from '$app/state';
import { formatDateTimeCompact, type TimeFormat } from '#lib/format-date.ts';
import type { ConversationEntry, TurnLabels } from '#lib/server/ai-chat/entity-versions.ts';

/**
 * With the time, since versions are often minutes apart, in the timezone and
 * clock the applicant chose. Both come from the `(app)` layout.
 */
export function formatEntryDate(date: Date | string): string {
	const { timeFormat, userTimezone } = page.data as {
		timeFormat: TimeFormat;
		userTimezone: string | null;
	};
	return formatDateTimeCompact(date, timeFormat, { timezone: userTimezone });
}

/**
 * A first version is a draft, whatever path wrote it. A message sent after
 * advice goes down the revision path, so what it writes first is stored as
 * `ai_revision`, and a connected app's writes are all `agent_revision`. With
 * nothing before either there was nothing to revise, so both are labelled as
 * the drafts they are.
 */
export function entryLabel(
	labels: TurnLabels,
	entry: ConversationEntry,
	versionNum: number
): string {
	if (versionNum === 1 && entry.type === 'ai_revision') return labels.ai_generation;
	if (versionNum === 1 && entry.type === 'agent_revision') return labels.agent_draft;
	return labels[entry.type] ?? 'Version';
}

export function isUserEntry(entry: ConversationEntry): boolean {
	return entry.type === 'manual_edit';
}

/**
 * Whether a text can fill a phone's screen, so that what is above it is out of
 * sight at its end. By its length and not its measured height: showing the
 * changes makes a text taller, and what depends on this must not come and go
 * with that.
 */
export function isLongText(text: string): boolean {
	return text.length > 800 || text.split('\n').length > 15;
}
