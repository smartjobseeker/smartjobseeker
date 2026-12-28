/**
 * What the email digest's settings may be, for its page and for a settings file
 * somebody imports.
 */
export const DIGEST_FREQUENCIES: readonly unknown[] = [1, 2, 3, 5, 7, 14];
export const DIGEST_MIN_SCORES: readonly unknown[] = [50, 60, 70, 80, 90];

export const isDigestHour = (hour: unknown): hour is number =>
	Number.isInteger(hour) && (hour as number) >= 0 && (hour as number) <= 23;
