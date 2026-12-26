/**
 * Where a code may be delivered.
 *
 * The redirect address is the one thing that decides who gets access: an app
 * can call itself anything, but the code goes here. So three kinds are allowed
 * and nothing else: an https address, an app on the person's own computer
 * (http on a loopback name), and the custom scheme of a known desktop app.
 * `javascript:` and `data:` would run in our own page.
 */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Desktop apps that are handed the code through a scheme of their own. Any
 * program can register a scheme, so this is a list and not a pattern; PKCE is
 * what keeps a code useless to a program that takes the scheme over.
 */
const APP_SCHEMES: Record<string, string> = { 'cursor:': 'Cursor' };

export const REDIRECT_URI_MAX = 500;

function parse(raw: string): URL | null {
	try {
		return new URL(raw);
	} catch {
		return null;
	}
}

export function isAllowedRedirectUri(raw: unknown): raw is string {
	if (typeof raw !== 'string' || raw.length > REDIRECT_URI_MAX) return false;
	const url = parse(raw);
	// A fragment is forbidden by the spec, and a user name in front of the host
	// (`https://claude.ai@evil.example`) is only ever there to mislead.
	if (!url || raw.includes('#') || url.username || url.password) return false;
	if (url.protocol === 'https:') return true;
	if (url.protocol === 'http:') return LOOPBACK.has(url.hostname);
	return url.protocol in APP_SCHEMES;
}

function withoutPort(raw: string): string | null {
	const url = parse(raw);
	if (!url || url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) return null;
	url.port = '';
	return url.href;
}

/**
 * Whether the app registered this address. To the letter, except for the port
 * of a loopback one: a desktop app takes whichever port is free when it starts
 * (RFC 8252, 7.3).
 */
export function isRegisteredRedirectUri(asked: string, registered: string[]): boolean {
	if (!isAllowedRedirectUri(asked)) return false;
	if (registered.includes(asked)) return true;
	const loopback = withoutPort(asked);
	return loopback !== null && registered.some((uri) => withoutPort(uri) === loopback);
}

export interface RedirectPlace {
	/** `web`: another site's server. `device`: a program on the person's computer. */
	kind: 'web' | 'device';
	/** The host as the browser will show it, `localhost`, or the desktop app's name. */
	name: string;
}

export function redirectPlace(uri: string): RedirectPlace {
	const url = new URL(uri);
	if (url.protocol === 'https:') return { kind: 'web', name: url.host };
	return { kind: 'device', name: APP_SCHEMES[url.protocol] ?? 'localhost' };
}

/** Pages that only pass the code on to VS Code, on whichever computer it runs. */
const DEVICE_RELAYS = new Set(['vscode.dev', 'insiders.vscode.dev']);

/**
 * Whether the app itself is a website, so that one person has it once. A
 * program can also use an https address, which is still shown as where access
 * goes, but it may be installed on several computers.
 */
export function isWebsiteApp(uri: string): boolean {
	const place = redirectPlace(uri);
	return place.kind === 'web' && !DEVICE_RELAYS.has(place.name);
}
