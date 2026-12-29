import type { ResumeData } from '#lib/server/resume/types.ts';

/**
 * What "fill it in yourself" starts from: the name and email the account
 * already has, so the first thing on the form is not an error about a name
 * the app knew all along.
 */
export function manualStart(
	user: { name?: string | null; email?: string | null } | null | undefined
): ResumeData {
	return {
		basics: {
			name: user?.name?.trim() ?? '',
			email: user?.email?.trim() || undefined
		}
	};
}
