/**
 * The environment an error report or trace is filed under, from the host the
 * app answers on. One rule for both sides: the server passes its
 * SJS_APP_URL_HOST, the browser its own hostname.
 *
 * Until 2026-12-21 the browser had a copy that knew production only as
 * `www.`, so an error on the bare domain, which production also serves, was
 * filed as development.
 */
export type EnvironmentName = 'development' | 'preview' | 'production';

export function environmentForHost(host: string): EnvironmentName {
	if (host.includes('preview.')) return 'preview';
	if (host.includes('dev.')) return 'development';
	if (host.includes('www.') || host.includes('smartjobseeker.com')) return 'production';
	return 'development';
}
