/**
 * What a device needs to be told to reach this instance, from the browser's
 * host: the tunnel URL, and which choice in the desktop app's server picker
 * this is.
 *
 * The app lists "Smart Job Seeker" (production), Preview, Dev and Custom;
 * any other host, a self-hosted instance included, is Custom with the tunnel
 * URL typed in. Without a host (SSR) it answers for www, the host the tunnel
 * is served on.
 */

const DEFAULT_HOST = 'www.smartjobseeker.com';

export function tunnelUrlFor(host: string | null): string {
	return `wss://${host ?? DEFAULT_HOST}/tunnel`;
}

/** The desktop app's name for this server, or null when it is Custom. */
export function desktopServerFor(host: string | null): string | null {
	const h = host ?? DEFAULT_HOST;
	if (h === 'smartjobseeker.com' || h === 'www.smartjobseeker.com') return 'Smart Job Seeker';
	if (h === 'preview.smartjobseeker.com') return 'Preview';
	if (h === 'dev.smartjobseeker.com') return 'Dev';
	return null;
}

/** A first device key's name, from the browser: "Windows PC", "Mac", "Linux PC". */
export function defaultDeviceName(userAgent: string | null): string {
	if (!userAgent) return 'My computer';
	if (/Mac OS X|Macintosh/.test(userAgent)) return 'Mac';
	if (/Windows/.test(userAgent)) return 'Windows PC';
	if (/Linux/.test(userAgent) && !/Android/.test(userAgent)) return 'Linux PC';
	return 'My computer';
}
