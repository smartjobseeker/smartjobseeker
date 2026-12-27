import { createSlots } from '#lib/server/utils/slots.ts';

/**
 * How many imports are read and restored at once in this process. Each holds
 * its whole file in memory, parsed, until it is done, so the ceilings on one
 * (export-zip.ts) only bound the app's memory together with this (SEC-008).
 */
export const importSlots = createSlots(2);
