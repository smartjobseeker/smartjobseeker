/**
 * Creating, changing and starting an import task all answer the same way: done,
 * or refused with a sentence the person can act on. The status is what a route
 * answers with; a caller that is not a route has the sentence.
 */
export interface Refused {
	ok: false;
	status: number;
	error: string;
}

export function refuse(status: number, error: string): Refused {
	return { ok: false, status, error };
}

/** Who asks, as far as these rules go. The signed-in user fits it. */
export interface ImportTaskUser {
	id: string;
	is_admin?: boolean | null;
	is_staff?: boolean | null;
	is_demo?: boolean | null;
}
