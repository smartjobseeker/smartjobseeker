/**
 * Whether this server finds jobs for people by itself ("Career sites &
 * remote job boards" among the imports). The picks run on cloud's worker, which reads the same env file,
 * so a page offers them, or the guide explains them, only where this is true.
 */
export function jobPicksOn(): boolean {
	return process.env.SJS_CORPUS_PICKS === 'on';
}
