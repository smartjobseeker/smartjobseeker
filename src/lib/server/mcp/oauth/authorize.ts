/**
 * The request behind `/oauth/authorize`, checked before anyone is asked
 * anything, and again when they answer.
 *
 * A request that does not check out is explained on the page and never sent
 * back to the app. The spec allows sending most errors to the redirect address,
 * but registration is open, so that would make this page a way to bounce a
 * visitor from our address to any other without a click.
 */

import { findClient, type OAuthClient } from './clients';
import { issuerFor, namesThisServer } from './metadata';
import { isRegisteredRedirectUri } from './redirect-uris';
import { isCodeChallenge } from './secrets';

export interface AuthorizeRequest {
	client: OAuthClient;
	redirectUri: string;
	codeChallenge: string;
	state: string | null;
}

export type AuthorizeCheck =
	{ ok: true; request: AuthorizeRequest } | { ok: false; message: string };

const refuse = (message: string): AuthorizeCheck => ({ ok: false, message });

const ONCE = [
	'client_id',
	'redirect_uri',
	'response_type',
	'code_challenge',
	'code_challenge_method',
	'state'
];

export async function checkAuthorizeRequest(url: URL): Promise<AuthorizeCheck> {
	const params = url.searchParams;
	if (ONCE.some((name) => params.getAll(name).length > 1)) {
		return refuse('The link names the same thing twice.');
	}

	const clientId = params.get('client_id');
	if (!clientId) return refuse('The link does not say which app is asking.');
	const client = await findClient(clientId);
	if (!client) return refuse('We could not find out which app is asking.');

	const redirectUri = params.get('redirect_uri');
	if (!redirectUri || !isRegisteredRedirectUri(redirectUri, client.redirectUris)) {
		return refuse('The link leads back to an address this app did not register.');
	}
	if (params.get('response_type') !== 'code') {
		return refuse('The app asked for a kind of sign-in we do not offer.');
	}
	const codeChallenge = params.get('code_challenge');
	if (
		!codeChallenge ||
		!isCodeChallenge(codeChallenge) ||
		params.get('code_challenge_method') !== 'S256'
	) {
		return refuse('The app does not support the secure sign-in we require (PKCE with S256).');
	}
	if (params.getAll('resource').some((resource) => !namesThisServer(resource, url))) {
		return refuse('The app asked for access to a different server than this one.');
	}

	return { ok: true, request: { client, redirectUri, codeChallenge, state: params.get('state') } };
}

/**
 * The address that carries the answer back. `iss` says who answered, so an app
 * signed in to several servers cannot be handed one's code as another's
 * (RFC 9207).
 */
export function answerUrl(
	request: AuthorizeRequest,
	answer: { code: string } | { error: 'access_denied' },
	url: URL
): string {
	const target = new URL(request.redirectUri);
	for (const [name, value] of Object.entries(answer)) target.searchParams.set(name, value);
	if (request.state !== null) target.searchParams.set('state', request.state);
	target.searchParams.set('iss', issuerFor(url));
	return target.href;
}
