import { getDomain } from 'tldts';

/** Whether two addresses are of one site: under the same registered domain. */
export function sameSite(one: string, other: string): boolean {
	const site = getDomain(one);
	return site !== null && site === getDomain(other);
}
