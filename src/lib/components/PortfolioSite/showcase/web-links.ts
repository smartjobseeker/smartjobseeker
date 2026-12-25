/** Links the owner typed in, checked before they become an `href`, and how the showcase words them. */

/**
 * A link the profile or theme holds, if it is a web link. These are typed
 * in by the owner and rendered as `href` on a public page, where a
 * `javascript:` URL would run on this app's origin for every visitor.
 */
export const web = (url: unknown): string | null =>
	typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? url.trim() : null;

export const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/** A side project's link label: `owner/repo` for GitHub, the bare host and path otherwise. */
export function projectLink(url: string): { isGithub: boolean; label: string } {
	const isGithub = url.includes('github.com');
	let label = bare(url);
	if (isGithub && !/^.*\.github\.com/.test(label)) label = label.replace('github.com/', '');
	return { isGithub, label };
}
