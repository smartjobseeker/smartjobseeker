/**
 * Takes an id before its row is written, so a call can be traced under it.
 */
import { db } from '#lib/server/db/index.ts';
import { sql } from 'drizzle-orm';

/**
 * Reserve the id an `ai_chats` row will get, before the work that fills it
 * starts. A unit of work that knows its row from the start can be one trace with
 * an id recomputable from the row (aiChatTraceSeed), context assembly included.
 * A reservation whose work fails before the insert leaves a gap in the sequence,
 * as a rolled-back insert always did.
 */
export function reserveAiChatId(): Promise<number> {
	return reserveSerialId('ai_chats');
}

/**
 * Reserve the id of the assistant thread a first turn will create, so that turn's
 * trace is in the thread's session like every turn after it.
 */
export function reserveConversationId(): Promise<number> {
	return reserveSerialId('agent_conversations');
}

async function reserveSerialId(table: 'ai_chats' | 'agent_conversations'): Promise<number> {
	const result = await db.execute<{ id: string }>(
		sql`SELECT nextval(pg_get_serial_sequence(${table}, 'id')) AS id`
	);
	return Number(result.rows[0].id);
}
