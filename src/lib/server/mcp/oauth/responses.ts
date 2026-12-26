/** Answers of the endpoints apps call, in the shape OAuth gives them. */

const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };

export function oauthJson(body: object, status = 200): Response {
	return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export function oauthError(error: string, description: string, status = 400): Response {
	return oauthJson({ error, error_description: description }, status);
}
