/**
 * A changed message sent again, against a real database: whose text the row holds
 * once the turn it replaces is gone, when the new one brings only advice and when
 * it fails.
 *
 * Skipped without a Postgres server to make a scratch database on (see
 * `test-utils/scratch-db.ts`).
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeStarMarkdown } from '#lib/interview/star.ts';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');

// The model. What it answers is each case's own.
const answer = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('../create-followup', () => ({
	createFollowupAiChat: async () =>
		answer.value === null
			? { success: false, message: 'The model is down' }
			: { success: true, message: 'ok', aiChat: { id: 3, response: answer.value } }
}));

const SCRATCH = 'sjs_test_replace_turn';
const PROFILE = 101;
const ADVICE = JSON.stringify({ text: '', feedback: 'Start with the numbers.' });
const NEW_TEXT = JSON.stringify({ text: 'A new draft.', feedback: '' });

let admin: pg.Client;
let client: pg.Client;
let app: typeof import('#lib/server/db/index.ts');
let turns: typeof import('../replace-turn');
let setTextThread: typeof import('#lib/server/texts/profile-texts.ts').setTextThread;

const KINDS = {
	letter: { table: 'application_letters', column: 'content', trail: 'letter_versions' },
	question: { table: 'application_questions', column: 'answer', trail: 'question_versions' },
	post: { table: 'posts', column: 'content', trail: 'post_versions' },
	cheat_sheet: { table: 'cheat_sheets', column: 'content', trail: 'cheat_sheet_versions' },
	story: { table: 'project_stories', column: 'situation', trail: 'story_versions' }
} as const;
type Kind = keyof typeof KINDS;
const ALL = Object.keys(KINDS) as Kind[];
/** The kinds whose text does not follow marks on its versions. */
const WITHOUT_MARKS: Kind[] = ['post', 'cheat_sheet', 'story'];

const NO_SECTIONS = { situation: null, task: null, action: null, result: null, reflection: null };
/** A story's text is its sections, the first of them here. */
const as = (kind: Kind, text: string) =>
	kind === 'story' ? serializeStarMarkdown({ ...NO_SECTIONS, situation: text }) : text;

let made = 0;
async function make(kind: Kind, text: string): Promise<number> {
	const { table, column } = KINDS[kind];
	const owner =
		kind === 'letter' || kind === 'question'
			? { application_id: 201, ...(kind === 'question' ? { question: 'Why this job?' } : {}) }
			: { profile_id: PROFILE, title: 'A move to Postgres' };
	const slug = kind === 'post' ? { slug: `post-${++made}` } : {};
	const row = { ...owner, ...slug, [column]: text, ai_chat_id: 2 };
	const names = Object.keys(row);
	const { rows } = await client.query(
		`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`)}) RETURNING id`,
		Object.values(row)
	);
	return rows[0].id;
}

async function version(
	kind: Kind,
	id: number,
	content: string | null,
	source: string,
	aiChat: number | null
): Promise<number> {
	const { rows } = await client.query(
		`INSERT INTO ${KINDS[kind].trail} (${kind}, content, source, ai_chat, user_request)
		 VALUES ($1, $2, $3, $4, 'A message') RETURNING id`,
		[id, content && as(kind, content), source, aiChat]
	);
	return rows[0].id;
}

const trail = async (kind: Kind, id: number) =>
	(
		await client.query(
			`SELECT content, source FROM ${KINDS[kind].trail} WHERE ${kind} = $1 ORDER BY id`,
			[id]
		)
	).rows;
const text = async (kind: Kind, id: number) => {
	const { table, column } = KINDS[kind];
	return (await client.query(`SELECT ${column} AS text FROM ${table} WHERE id = $1`, [id])).rows[0]
		.text;
};

/** What the followup route of each kind does with a changed message. */
async function sendAgain(kind: Kind, id: number, replaceVersionId: number) {
	const of = { kind, id, profileId: PROFILE };
	const setAiChat = (aiChatId: number | null) => setTextThread(kind, id, aiChatId);
	const { replaced, aiChatId } = await turns.removeReplacedTurn(of, {
		replaceVersionId,
		lastShownId: replaceVersionId
	});
	await setAiChat(aiChatId);
	const followups = {
		letter: async () =>
			(await import('../application-letter-followup')).createApplicationLetterFollowup,
		question: async () =>
			(await import('../application-question-followup')).createApplicationQuestionFollowup,
		post: async () => (await import('../profile-post-followup')).createProfilePostFollowup,
		cheat_sheet: async () =>
			(await import('../profile-cheatsheet-followup')).createProfileCheatSheetFollowup,
		story: async () => (await import('../profile-story-followup')).createProfileStoryFollowup
	};
	const followup = await followups[kind]();
	return await turns.writeInPlaceOf(of, replaced, setAiChat, () =>
		followup(id, 'Another message', true, true, 'feedback', replaced.leftByAi)
	);
}

describeDb('a changed message sent again', () => {
	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		await client.query(`
			INSERT INTO users (id, email, is_approved) VALUES ('alex', 'alex@example.com', true);
			INSERT INTO profiles (id, user_id, title) VALUES (${PROFILE}, 'alex', 'Backend Developer');
			INSERT INTO applications (id, profile_id) VALUES (201, ${PROFILE});
			INSERT INTO ai_chats (id, profile_id, system_prompt, user_prompt)
			VALUES (1, ${PROFILE}, '', ''), (2, ${PROFILE}, '', ''), (3, ${PROFILE}, '', '');
		`);
		// The app's db module reads these when it is first imported.
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		app = await import('#lib/server/db/index.ts');
		turns = await import('../replace-turn');
		({ setTextThread } = await import('#lib/server/texts/profile-texts.ts'));
	}, 120_000);

	beforeEach(() => {
		answer.value = ADVICE;
	});

	afterAll(async () => {
		// The app's pools first, or dropping the database kills their connections under them.
		if (app) await Promise.all([app.db.$client.end(), app.dbDirect.$client.end()]);
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	describe.each(ALL)('on a %s that began with advice', (kind) => {
		let id: number;
		let draft: number;
		beforeEach(async () => {
			id = await make(kind, 'The draft.');
			await version(kind, id, null, 'ai_advice', 1);
			draft = await version(kind, id, 'The draft.', 'ai_generation', 2);
		});

		it('keeps the draft as the AI’s when only advice comes back', async () => {
			expect(await sendAgain(kind, id, draft)).toMatchObject({ success: true });
			expect(await text(kind, id)).toBe('The draft.');
			expect(await trail(kind, id)).toEqual([
				{ content: expect.stringContaining('The draft.'), source: 'ai_generation' },
				{ content: null, source: 'ai_advice' },
				{ content: null, source: 'ai_advice' }
			]);
		});

		it('leaves the draft out when a new one comes back', async () => {
			answer.value = NEW_TEXT;
			await sendAgain(kind, id, draft);
			expect((await trail(kind, id)).map((v) => v.source)).toEqual(['ai_advice', 'ai_revision']);
		});

		it('has it back as it was when the model fails', async () => {
			const before = await trail(kind, id);
			answer.value = null;
			expect(await sendAgain(kind, id, draft)).toMatchObject({ success: false });
			expect(await trail(kind, id)).toEqual(before);
			expect(await text(kind, id)).toBe('The draft.');
		});
	});

	describe.each(WITHOUT_MARKS)('on a %s with an older version', (kind) => {
		let id: number;
		let second: number;
		beforeEach(async () => {
			id = await make(kind, 'The second.');
			await version(kind, id, 'The first.', 'manual_edit', 1);
			second = await version(kind, id, 'The second.', 'ai_revision', 2);
		});

		it('goes back to that version when only advice comes back', async () => {
			await sendAgain(kind, id, second);
			expect(await text(kind, id)).toBe('The first.');
		});

		it('has the removed text back when the model fails', async () => {
			answer.value = null;
			await sendAgain(kind, id, second);
			expect(await text(kind, id)).toBe('The second.');
		});

		it('leaves a text that is not one of the removed versions', async () => {
			const { table, column } = KINDS[kind];
			await client.query(`UPDATE ${table} SET ${column} = 'Picked earlier.' WHERE id = $1`, [id]);
			await sendAgain(kind, id, second);
			expect(await text(kind, id)).toBe('Picked earlier.');
		});
	});
});
