import { fail } from '@sveltejs/kit';
import { createSlots, createTurns } from '#lib/server/utils/slots.ts';

/**
 * How many imports are read and restored at once in this process. Each holds
 * its whole file in memory, parsed, until it is done, so the ceilings on one
 * (export-zip.ts) only bound the app's memory together with this (SEC-008).
 */
export const importSlots = createSlots(2);

/**
 * The same for an export, whose archive is built in memory. Taken by account:
 * they go in turns, and one may have two waiting (SEC-131).
 */
export const exportSlots = createSlots(2, { maxWaiting: 2 });

/**
 * The imports an account may have here, waiting ones included. One that waits
 * for a slot holds its file, and stands in everybody's way.
 */
const importsPerAccount = createTurns(2);

/** Run an import action from before its file is read, or refuse a third one. */
export async function withImportTurn<T>(userId: string | undefined, work: () => Promise<T>) {
	const leave = userId === undefined ? () => {} : importsPerAccount.enter(userId);
	if (!leave) {
		return fail(429, { error: 'Your other imports are still running. Please wait for them.' });
	}
	try {
		return await work();
	} finally {
		leave();
	}
}
