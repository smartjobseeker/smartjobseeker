/**
 * The application-text tools against a real database, end to end and
 * self-cleaning.
 *
 * The unit tests mock every read these tools do, which is right for the logic
 * and useless for the half that is SQL: four tables, two different ownership
 * shapes, a story whose text is five columns joined at read time, and an
 * aggregate over each trail. A mock cannot disagree with itself.
 *
 * The property worth verifying against real rows is the one the whole design
 * rests on: **the write must not reach the text**. So every write here is
 * followed by a read of the committed column, checked to be exactly what it was
 * before.
 *
 * It creates its own job, application, letter, question, story and cheat sheet,
 * does everything to them — including starting the texts the create verbs start —
 * and deletes them again.
 *
 *   npx dotenvx run -f /app/.env -- npx tsx scripts/verify-mcp-texts.ts <profileId>
 */
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	application_letters,
	application_questions,
	applications,
	capability_edits,
	capability_requests,
	cheat_sheet_versions,
	cheat_sheets,
	job_importers,
	jobs,
	letter_versions,
	mcp_keys,
	notifications,
	profiles,
	project_stories,
	question_versions,
	story_versions
} from '#lib/server/db/schema.ts';
import { serializeStarMarkdown } from '#lib/interview/star.ts';
import { revertEdit } from '#lib/server/ai-chat/edit-log.ts';
import {
	QUESTION_MAX,
	listProfileTexts,
	readProfileText
} from '#lib/server/texts/profile-texts.ts';
import { callTool } from '#lib/server/mcp/call.ts';
import { approveRequest } from '#lib/server/mcp/requests.ts';
import { createMcpKey } from '#lib/server/mcp/keys.ts';
import { toolsFor } from '#lib/server/mcp/tools.ts';
import type { VerifiedMcpKey } from '#lib/server/mcp/keys.ts';
import {
	LETTER_VERSIONS,
	QUESTION_VERSIONS,
	summarizeMarks,
	syncLiveText
} from '#lib/server/ai-chat/entity-versions.ts';
import { markApplicationTextsSent } from '#lib/server/texts/version-marks.ts';

const profileId = Number(process.argv[2]);
if (!Number.isInteger(profileId)) {
	console.error('usage: verify-mcp-texts.ts <profileId>');
	process.exit(1);
}
const startedAt = new Date();

let failures = 0;
function check(what: string, ok: boolean, detail: unknown = '') {
	console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}${detail === '' ? '' : `  → ${detail}`}`);
	if (!ok) failures++;
}

function text(result: { content: { text: string }[] }): string {
	return result.content.map((part) => part.text).join('\n');
}

const LETTER_TEXT = 'Dear hiring manager,\n\nI shipped the importer in six weeks.';
const ANSWER_TEXT = 'Because the product is the reason I would get up for it.';
const SHEET_TEXT = '## Questions to ask\n- Who owns the roadmap?';
const STORY = {
	situation: 'The importer was slow.',
	task: 'Make it fast.',
	action: 'I profiled it.'
};

async function main() {
	const [profile] = await db
		.select({ id: profiles.id, userId: profiles.user_id })
		.from(profiles)
		.where(eq(profiles.id, profileId))
		.limit(1);
	if (!profile?.userId) throw new Error(`profile ${profileId} has no user`);

	/* --- scratch rows ----------------------------------------------------- */

	const [job] = await db
		.insert(jobs)
		.values({
			title: 'ZZ Verify Texts Job',
			company: 'Verify Co',
			status: 'draft',
			created_manually: true,
			date_created: new Date(),
			date_updated: new Date()
		})
		.returning({ id: jobs.id });
	await db.insert(job_importers).values({ job_id: job.id, profile_id: profileId });

	const [application] = await db
		.insert(applications)
		.values({
			profile_id: profileId,
			job_id: job.id,
			status: 'draft',
			date_created: new Date(),
			date_updated: new Date()
		})
		.returning({ id: applications.id });

	const [letter] = await db
		.insert(application_letters)
		.values({
			application_id: application.id,
			letter_type: 'cover_letter',
			content: LETTER_TEXT,
			date_created: new Date()
		})
		.returning({ id: application_letters.id });

	const [question] = await db
		.insert(application_questions)
		.values({
			application_id: application.id,
			question: 'Why do you want to work here?',
			answer: ANSWER_TEXT,
			date_created: new Date()
		})
		.returning({ id: application_questions.id });

	const [story] = await db
		.insert(project_stories)
		.values({
			profile_id: profileId,
			title: 'ZZ Verify Story',
			...STORY,
			date_created: new Date()
		})
		.returning({ id: project_stories.id });

	const [sheet] = await db
		.insert(cheat_sheets)
		.values({
			profile_id: profileId,
			title: 'ZZ Verify Sheet',
			content: SHEET_TEXT,
			date_created: new Date()
		})
		.returning({ id: cheat_sheets.id });

	const minted = await createMcpKey({
		userId: profile.userId,
		profileId,
		name: 'ZZ Verify Texts Key',
		scope: 'write',
		readScope: 'record'
	});
	if (!minted) throw new Error('could not mint a key for this profile');

	const KEY: VerifiedMcpKey = {
		keyId: minted.id,
		userId: profile.userId,
		profileId,
		scope: 'write',
		// The NARROW end on purpose: these are the applicant's own words, so they
		// must be reachable without the documents dimension.
		readScope: 'record',
		name: 'ZZ Verify Texts Key'
	};

	try {
		/* --- the tool surface --------------------------------------------- */

		const names = new Set((await toolsFor('write')).map((tool) => tool.name));
		check(
			'the text tools are listed',
			['list_texts', 'read_text', 'add_text_version'].every((name) => names.has(name))
		);

		/* --- reads ---------------------------------------------------------- */

		const all = await callTool('list_texts', { profile_id: profileId }, KEY);
		const listed = text(all);
		check(
			'all four kinds are listed',
			[
				`[letter ${letter.id}]`,
				`[question ${question.id}]`,
				`[story ${story.id}]`,
				`[cheat_sheet ${sheet.id}]`
			].every((needle) => listed.includes(needle))
		);

		const onApplication = text(
			await callTool('list_texts', { profile_id: profileId, application_id: application.id }, KEY)
		);
		check(
			'an application names its letter and its question',
			onApplication.includes(`[letter ${letter.id}]`) &&
				onApplication.includes(`[question ${question.id}]`)
		);
		check(
			'and nothing that belongs to the profile instead',
			!onApplication.includes(`[story ${story.id}]`) &&
				!onApplication.includes(`[cheat_sheet ${sheet.id}]`)
		);

		const oneKind = text(
			await callTool('list_texts', { profile_id: profileId, kind: 'story' }, KEY)
		);
		check(
			'a kind filter returns only that kind',
			oneKind.includes(`[story ${story.id}]`) && !oneKind.includes(`[letter ${letter.id}]`)
		);

		const readLetter = await callTool(
			'read_text',
			{ profile_id: profileId, kind: 'letter', text_id: letter.id },
			KEY
		);
		check('read_text returns the letter', text(readLetter).includes('shipped the importer'));

		const readQuestion = text(
			await callTool(
				'read_text',
				{ profile_id: profileId, kind: 'question', text_id: question.id },
				KEY
			)
		);
		check(
			'an answer comes back with the question it answers',
			readQuestion.includes('Why do you want to work here?') &&
				readQuestion.includes('get up for it')
		);

		const readStory = text(
			await callTool('read_text', { profile_id: profileId, kind: 'story', text_id: story.id }, KEY)
		);
		check(
			'a story is assembled from its columns as STAR markdown',
			readStory.includes('## Situation') && readStory.includes('The importer was slow.')
		);

		/* --- the scope ------------------------------------------------------ */

		const wrongKind = await callTool(
			'read_text',
			{ profile_id: profileId, kind: 'story', text_id: letter.id },
			KEY
		);
		check(
			'a letter id used as a story id reaches nothing',
			wrongKind.isError === true,
			text(wrongKind).slice(0, 60)
		);

		const [other] = await db
			.select({ id: profiles.id })
			.from(profiles)
			.where(sql`${profiles.id} <> ${profileId}`)
			.limit(1);
		if (other) {
			check(
				'another profile cannot read this letter',
				(await readProfileText('letter', letter.id, other.id)) === null,
				`profile ${other.id}`
			);
			check(
				'another profile cannot read this story',
				(await readProfileText('story', story.id, other.id)) === null
			);
		} else {
			console.log('  --   only one profile exists, so cross-profile scope is untested');
		}

		/* --- starting one that does not exist yet --------------------------- */

		const startedLetter = await callTool(
			'add_letter',
			{
				profile_id: profileId,
				application_id: application.id,
				letter_type: 'cheat_sheet',
				rationale: 'They asked for notes to take into the interview.'
			},
			KEY
		);
		check('a letter can be started under an application', startedLetter.isError === undefined);
		// The half a mock cannot check: which row it landed under, and that it is
		// empty. A create that passed the profile id where the application id goes
		// would write onto a stranger's application rather than failing.
		const made = await db
			.select({ id: application_letters.id, content: application_letters.content })
			.from(application_letters)
			.where(
				and(
					eq(application_letters.application_id, application.id),
					eq(application_letters.letter_type, 'cheat_sheet')
				)
			);
		check('it is on that application, once', made.length === 1);
		check(
			'and it is empty, so the text still has to arrive as a version',
			made[0]?.content == null
		);
		check(
			'the result hands back the id the second call needs',
			made[0] !== undefined && text(startedLetter).includes(String(made[0].id)),
			text(startedLetter).slice(0, 80)
		);

		const duplicateLetter = await callTool(
			'add_letter',
			{
				profile_id: profileId,
				application_id: application.id,
				letter_type: 'cover_letter',
				rationale: 'Writing the cover letter.'
			},
			KEY
		);
		check(
			'a second letter of a type the application has is refused',
			duplicateLetter.isError === true && text(duplicateLetter).includes('add_text_version'),
			text(duplicateLetter).slice(0, 80)
		);

		const badType = await callTool(
			'add_letter',
			{
				profile_id: profileId,
				application_id: application.id,
				letter_type: 'thank_you_note',
				rationale: 'A type that does not exist.'
			},
			KEY
		);
		check('a letter type the list has no name for is refused', badType.isError === true);

		const unownedApplication = await callTool(
			'add_letter',
			{
				profile_id: profileId,
				// An application id is a global address the way a profile id is not.
				application_id: application.id + 10_000_000,
				letter_type: 'cover_letter',
				rationale: 'An application this key cannot reach.'
			},
			KEY
		);
		check(
			'an application this profile does not own is refused',
			unownedApplication.isError === true
		);

		const startedSheet = await callTool(
			'add_cheat_sheet',
			{
				profile_id: profileId,
				cheat_sheet_title: 'ZZ Verify Started Sheet',
				rationale: 'Checking the profile-owned branch still names the profile.'
			},
			KEY
		);
		check(
			'a profile-owned text still starts with no application',
			startedSheet.isError === undefined
		);
		const madeSheet = await db
			.select({ id: cheat_sheets.id, content: cheat_sheets.content })
			.from(cheat_sheets)
			.where(
				and(
					eq(cheat_sheets.profile_id, profileId),
					eq(cheat_sheets.title, 'ZZ Verify Started Sheet')
				)
			);
		check(
			'and lands on the profile, empty',
			madeSheet.length === 1 && madeSheet[0].content == null
		);

		/* --- a question, as the employer asked it --------------------------- */

		check('add_question is offered', names.has('add_question'));

		// Two paragraphs on purpose: the wording is stored as it arrived, trimmed
		// and nothing more, so a question in parts keeps its parts.
		const ASKED = 'What is your notice period?\n\n(In weeks, please.)';
		const startedQuestion = await callTool(
			'add_question',
			{
				profile_id: profileId,
				application_id: application.id,
				question_asked: `  ${ASKED}\n`,
				rationale: 'The application form asks it, and they pasted the form.'
			},
			KEY
		);
		check(
			'a question can be started under an application',
			startedQuestion.isError === undefined,
			text(startedQuestion).slice(0, 80)
		);
		const asked = await db
			.select({ id: application_questions.id, answer: application_questions.answer })
			.from(application_questions)
			.where(
				and(
					eq(application_questions.application_id, application.id),
					eq(application_questions.question, ASKED)
				)
			);
		check('it is on that application, once, worded as it was asked', asked.length === 1);
		check(
			'with no answer, so the answer still has to arrive as a version',
			asked[0]?.answer == null
		);
		check(
			'the result hands back the id the second call needs',
			asked[0] !== undefined && text(startedQuestion).includes(String(asked[0].id)),
			text(startedQuestion).slice(0, 80)
		);

		const duplicateQuestion = await callTool(
			'add_question',
			{
				profile_id: profileId,
				application_id: application.id,
				// The fixture's question, broken and cased the way a paste breaks it.
				question_asked: 'why do you want to work\nHERE?',
				rationale: 'The same question again.'
			},
			KEY
		);
		check(
			'the same question again, spaced and cased differently, is refused',
			duplicateQuestion.isError === true && text(duplicateQuestion).includes('add_text_version'),
			text(duplicateQuestion).slice(0, 80)
		);

		const wholeForm = await callTool(
			'add_question',
			{
				profile_id: profileId,
				application_id: application.id,
				question_asked: 'x'.repeat(QUESTION_MAX + 1),
				rationale: 'A whole form in one row.'
			},
			KEY
		);
		check('more than one question can be is refused', wholeForm.isError === true);

		const unownedQuestion = await callTool(
			'add_question',
			{
				profile_id: profileId,
				application_id: application.id + 10_000_000,
				question_asked: 'Why us?',
				rationale: 'An application this key cannot reach.'
			},
			KEY
		);
		check(
			'a question on an application this profile does not own is refused',
			unownedQuestion.isError === true
		);

		// The pair the create exists for: the question, then its answer as a
		// version, which is the draft answer until the applicant marks one final.
		if (asked[0]) {
			const answered = await callTool(
				'add_question_version',
				{
					profile_id: profileId,
					text_id: asked[0].id,
					question_content: 'Four weeks from signing.',
					rationale: 'They told me their notice period.'
				},
				KEY
			);
			check(
				'its answer is written as a version',
				answered.isError === undefined,
				text(answered).slice(0, 80)
			);
			const [afterAnswer] = await db
				.select({ answer: application_questions.answer })
				.from(application_questions)
				.where(eq(application_questions.id, asked[0].id));
			check(
				'and is the draft answer, nothing being final',
				afterAnswer?.answer === 'Four weeks from signing.'
			);
		}

		/* --- the write, and what it must not touch -------------------------- */

		const wrote = await callTool(
			'add_letter_version',
			{
				profile_id: profileId,
				text_id: letter.id,
				letter_content: 'Dear hiring manager,\n\nI shipped the importer in six weeks, alone.',
				letter_note: 'Named that you did it alone.',
				rationale: 'They asked for something more specific.'
			},
			KEY
		);
		check('a version is written directly on a write key', wrote.isError === undefined);
		check(
			'and the result says it waits, and the letter has not changed',
			text(wrote).includes('Nothing on the letter has changed yet')
		);

		const [afterWrite] = await db
			.select({ content: application_letters.content })
			.from(application_letters)
			.where(eq(application_letters.id, letter.id));
		check(
			'THE LETTER SAYS WHAT IT SAID',
			afterWrite.content === LETTER_TEXT,
			`is ${JSON.stringify(afterWrite.content)}`
		);

		const trail = await db
			.select({
				source: letter_versions.source,
				content: letter_versions.content,
				waiting: letter_versions.waiting
			})
			.from(letter_versions)
			.where(eq(letter_versions.letter, letter.id))
			.orderBy(asc(letter_versions.id));
		check(
			'the applicant’s original is kept as the baseline first',
			trail.length === 2 && trail[0].source === 'manual_edit' && trail[0].content === LETTER_TEXT,
			trail.map((v) => v.source).join(' → ')
		);
		check(
			'and the new version is labelled as an agent’s, and waiting',
			trail[1]?.source === 'agent_revision' &&
				(trail[1]?.content ?? '').includes('alone') &&
				trail[1].waiting
		);

		const nowWaiting = text(
			await callTool('list_texts', { profile_id: profileId, kind: 'letter' }, KEY)
		);
		check('the list says a version is waiting', /is waiting for the applicant/.test(nowWaiting));

		const again = await callTool(
			'add_letter_version',
			{
				profile_id: profileId,
				text_id: letter.id,
				letter_content: 'Dear hiring manager,\n\nI shipped the importer in six weeks, alone.',
				rationale: 'the same thing again'
			},
			KEY
		);
		check('the same text again is refused', again.isError === true, text(again).slice(0, 60));

		/* --- a story writes markdown and leaves the columns alone ----------- */

		const wroteStory = await callTool(
			'add_story_version',
			{
				profile_id: profileId,
				text_id: story.id,
				story_content:
					'Situation:\nThe importer was slow.\n\nTask:\nMake it fast.\n\nResult:\nIt was.',
				story_note: 'Added the result.',
				rationale: 'The story stopped before the outcome.'
			},
			KEY
		);
		check(
			'a story version is written',
			wroteStory.isError === undefined,
			text(wroteStory).slice(0, 80)
		);

		const [afterStory] = await db
			.select({
				situation: project_stories.situation,
				task: project_stories.task,
				action: project_stories.action,
				result: project_stories.result
			})
			.from(project_stories)
			.where(eq(project_stories.id, story.id));
		check(
			'THE STORY’S OWN COLUMNS ARE UNTOUCHED',
			afterStory.situation === STORY.situation &&
				afterStory.action === STORY.action &&
				afterStory.result === null
		);

		const storyTrail = await db
			.select({ content: story_versions.content, source: story_versions.source })
			.from(story_versions)
			.where(eq(story_versions.story, story.id))
			.orderBy(asc(story_versions.id));
		check(
			'the baseline is the story as its columns had it',
			storyTrail[0]?.content === serializeStarMarkdown(STORY)
		);
		check(
			'and the version is canonical STAR markdown, not what was sent',
			storyTrail[1]?.content ===
				serializeStarMarkdown({
					situation: STORY.situation,
					task: 'Make it fast.',
					result: 'It was.'
				}),
			JSON.stringify(storyTrail[1]?.content?.slice(0, 60))
		);

		/* --- the reader agrees with the tools ------------------------------- */

		const summaries = await listProfileTexts(profileId, { kind: 'letter', limit: 50 });
		const summary = summaries.find((row) => row.id === letter.id);
		check(
			'the reader reports a draft with a version waiting',
			summary?.status === 'draft' && summary?.waiting && summary?.versions === 2,
			`${summary?.versions} versions`
		);
		check(
			'and points at its page',
			summary?.path === `/applications/${application.id}/texts/${letter.id}`
		);

		/* --- a request, whose approval makes the version the text ----------- */

		const ASK = { ...KEY, scope: 'propose' as const };
		const actor = { profileId, isStaff: false };
		const letterSays = async () =>
			(
				await db
					.select({ content: application_letters.content })
					.from(application_letters)
					.where(eq(application_letters.id, letter.id))
			)[0].content;
		const askFor = async (letter_content: string) => {
			const asked = await callTool(
				'add_letter_version',
				{ profile_id: profileId, text_id: letter.id, letter_content, rationale: 'Shorter.' },
				ASK
			);
			return { said: text(asked), id: Number(asked.structuredContent?.request_id) };
		};

		const APPROVED = 'Dear hiring manager,\n\nSix weeks, one importer.';
		const request = await askFor(APPROVED);
		check(
			'a request says approving makes it the letter',
			/Approving makes this the letter/.test(request.said),
			request.said.slice(0, 60)
		);
		check('and changes nothing yet', (await letterSays()) === LETTER_TEXT);
		const approved = await approveRequest(request.id, actor);
		check(
			'APPROVING IT MAKES IT THE LETTER',
			approved.ok && (await letterSays()) === APPROVED,
			await letterSays()
		);
		const undone =
			approved.ok && approved.editId ? await revertEdit(approved.editId, actor) : approved;
		check(
			'and undoing that puts the old letter back',
			undone.ok && (await letterSays()) === LETTER_TEXT,
			'error' in undone ? undone.error : ''
		);

		const stale = await askFor('Dear hiring manager,\n\nFour weeks.');
		await db.insert(letter_versions).values({
			letter: letter.id,
			content: 'Mine, typed since.',
			source: 'manual_edit',
			date_created: new Date()
		});
		await syncLiveText(LETTER_VERSIONS, letter.id);
		const refused = await approveRequest(stale.id, actor);
		check(
			'a letter that changed since is not replaced',
			!refused.ok && (await letterSays()) === 'Mine, typed since.',
			'error' in refused ? refused.error : ''
		);

		/* --- sent, on an app's word and on the applicant's ------------------ */

		/** Only the versions that carry a mark. */
		const sentMarks = async () => ({
			letter: (await summarizeMarks(LETTER_VERSIONS, [letter.id])).get(letter.id) ?? [],
			drafted: (await summarizeMarks(QUESTION_VERSIONS, [question.id])).get(question.id) ?? []
		});
		// The answer as an app drafted it into an empty one.
		await db.delete(question_versions).where(eq(question_versions.question, question.id));
		await db
			.update(application_questions)
			.set({ answer: null })
			.where(eq(application_questions.id, question.id));
		await callTool(
			'add_question_version',
			{
				profile_id: profileId,
				text_id: question.id,
				question_content: 'Because of the product.',
				rationale: 'A first draft.'
			},
			KEY
		);
		const sent = await callTool(
			'edit_application_details',
			{
				profile_id: profileId,
				application_id: application.id,
				application_sent_date: '2026-12-20',
				rationale: 'They said it went out.'
			},
			KEY
		);
		let marked = await sentMarks();
		check('an app can say the application is sent', sent.isError === undefined);
		check(
			'which marks the letter they typed',
			marked.letter.some((v) => v.sent_on === '2026-12-20')
		);
		check('BUT NOT THE ANSWER ONLY AN AI WROTE', marked.drafted.length === 0);
		check(
			'and the result names it',
			/Not marked as sent: /.test(text(sent)),
			text(sent).slice(-260)
		);
		const back = await revertEdit(Number(sent.structuredContent?.change_id), actor);
		marked = await sentMarks();
		check(
			'undoing it takes the mark off again',
			back.ok && !marked.letter.some((v) => v.sent_on),
			'error' in back ? back.error : ''
		);
		await markApplicationTextsSent(application.id, '2026-12-20');
		marked = await sentMarks();
		check('the applicant’s own word marks both', marked.drafted[0]?.sent_on === '2026-12-20');

		const onSent = await askFor('Dear hiring manager,\n\nAfter it went out.');
		const added = await approveRequest(onSent.id, actor);
		check(
			'approving a version of a sent letter only adds it, and the request said so',
			/only adds the version/.test(onSent.said) &&
				added.ok &&
				(await letterSays()) === 'Mine, typed since.'
		);
	} finally {
		/* --- cleanup -------------------------------------------------------- */

		const requests = await db
			.select({ id: capability_requests.id })
			.from(capability_requests)
			.where(
				and(
					eq(capability_requests.profile_id, profileId),
					gte(capability_requests.date_created, startedAt)
				)
			);
		if (requests.length > 0) {
			await db.delete(capability_requests).where(
				inArray(
					capability_requests.id,
					requests.map((r) => r.id)
				)
			);
		}
		await db
			.delete(capability_edits)
			.where(
				and(
					eq(capability_edits.profile_id, profileId),
					gte(capability_edits.date_created, startedAt)
				)
			);
		await db
			.delete(notifications)
			.where(
				and(eq(notifications.user_id, profile.userId), gte(notifications.created_at, startedAt))
			);

		// The version trails cascade from their entities, and the letter and the
		// question cascade from the application — deleted explicitly anyway, so a
		// missing cascade shows up here rather than as rows nobody looks at.
		await db.delete(letter_versions).where(eq(letter_versions.letter, letter.id));
		// Every question on the scratch application, not only the fixture: the
		// create verb starts one of its own, and an answer version goes under it.
		const scratchQuestions = (
			await db
				.select({ id: application_questions.id })
				.from(application_questions)
				.where(eq(application_questions.application_id, application.id))
		).map((row) => row.id);
		if (scratchQuestions.length > 0) {
			await db
				.delete(question_versions)
				.where(inArray(question_versions.question, scratchQuestions));
		}
		await db.delete(story_versions).where(eq(story_versions.story, story.id));
		await db.delete(cheat_sheet_versions).where(eq(cheat_sheet_versions.cheat_sheet, sheet.id));
		// Every letter on the scratch application, not only the fixture: the create
		// verb makes one of its own, and the cascade from `applications` would take
		// it either way — deleted here so a missing cascade shows up as a failure
		// rather than as rows nobody looks at.
		await db
			.delete(application_letters)
			.where(eq(application_letters.application_id, application.id));
		await db
			.delete(cheat_sheets)
			.where(
				and(
					eq(cheat_sheets.profile_id, profileId),
					eq(cheat_sheets.title, 'ZZ Verify Started Sheet')
				)
			);
		await db
			.delete(application_questions)
			.where(eq(application_questions.application_id, application.id));
		await db.delete(project_stories).where(eq(project_stories.id, story.id));
		await db.delete(cheat_sheets).where(eq(cheat_sheets.id, sheet.id));
		await db.delete(applications).where(eq(applications.id, application.id));
		await db.delete(jobs).where(eq(jobs.id, job.id));
		await db.delete(mcp_keys).where(eq(mcp_keys.id, minted.id));

		const leftover = await db
			.select({ id: application_letters.id })
			.from(application_letters)
			.where(eq(application_letters.id, letter.id))
			.limit(1);
		check('the scratch rows are gone', leftover.length === 0);
	}

	console.log(failures === 0 ? '\nall checks passed' : `\n${failures} FAILED`);
	process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
