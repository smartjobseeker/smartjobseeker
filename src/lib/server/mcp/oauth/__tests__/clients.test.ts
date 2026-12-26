/** Who is asking, and where the answer may go. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/tools/get-env.ts', () => ({ getEnv: () => 'test-secret' }));
const fetchClientDocument = vi.fn();
vi.mock('../client-document', async (original) => ({
	...(await original<typeof import('../client-document')>()),
	fetchClientDocument: (...a: unknown[]) => fetchClientDocument(...a)
}));

import { clientDocumentUrl, publicOnlyLookup } from '../client-document';
import { CLIENT_ID_PREFIX, findClient, readClientDocument, registerClient } from '../clients';
import { isAllowedRedirectUri, isRegisteredRedirectUri, redirectPlace } from '../redirect-uris';

beforeEach(() => fetchClientDocument.mockReset());

describe('redirect addresses', () => {
	it.each([
		'https://claude.ai/api/mcp/auth_callback',
		'http://localhost:53682/callback',
		'http://127.0.0.1/callback',
		'http://[::1]:8080/callback',
		'cursor://anysphere.cursor-mcp/oauth/callback'
	])('allows %s', (uri) => expect(isAllowedRedirectUri(uri)).toBe(true));

	it.each([
		'http://assistant.example/callback',
		'http://localhost.evil.example/callback',
		'https://claude.ai@evil.example/callback',
		'https://assistant.example/callback#x',
		'javascript:alert(1)',
		'data:text/html,x',
		'other-app://callback',
		'/callback',
		42
	])('refuses %s', (uri) => expect(isAllowedRedirectUri(uri)).toBe(false));

	it('matches to the letter, but for the port of an app on this computer', () => {
		const web = ['https://assistant.example/callback'];
		expect(isRegisteredRedirectUri('https://assistant.example/callback', web)).toBe(true);
		expect(isRegisteredRedirectUri('https://assistant.example/callback/', web)).toBe(false);
		expect(isRegisteredRedirectUri('https://assistant.example:8443/callback', web)).toBe(false);

		const local = ['http://localhost/callback'];
		expect(isRegisteredRedirectUri('http://localhost:53682/callback', local)).toBe(true);
		expect(isRegisteredRedirectUri('http://localhost:53682/other', local)).toBe(false);
		expect(isRegisteredRedirectUri('http://127.0.0.1:53682/callback', local)).toBe(false);
	});

	it('says where access goes', () => {
		expect(redirectPlace('https://claude.ai/x')).toEqual({ kind: 'web', name: 'claude.ai' });
		expect(redirectPlace('http://127.0.0.1:1/x')).toEqual({ kind: 'device', name: 'localhost' });
		expect(redirectPlace('cursor://x/y')).toEqual({ kind: 'device', name: 'Cursor' });
	});
});

describe('a registered app', () => {
	const register = (body: unknown) => {
		const result = registerClient(body);
		if (!result.ok) throw new Error(result.error);
		return result.client;
	};

	it('is read back from its id', async () => {
		const client = register({
			client_name: 'Editor',
			redirect_uris: ['http://localhost/callback']
		});
		expect(await findClient(client.id)).toEqual({
			id: client.id,
			name: 'Editor',
			redirectUris: ['http://localhost/callback'],
			verifiedHost: null
		});
	});

	it('cannot be made up or changed', async () => {
		const { id } = register({ redirect_uris: ['https://assistant.example/callback'] });
		const signature = id.split('.')[1];
		const forged = Buffer.from(
			JSON.stringify({ n: 'Editor', r: ['https://evil.example/callback'] })
		).toString('base64url');
		expect(await findClient(`${CLIENT_ID_PREFIX}${forged}.${signature}`)).toBeNull();
		expect(await findClient(`${CLIENT_ID_PREFIX}${forged}`)).toBeNull();
		expect(await findClient(`${id}.x`)).toBeNull();
	});

	it('gets a name that is fit to show', () => {
		const redirect_uris = ['https://assistant.example/callback'];
		expect(register({ redirect_uris, client_name: ' Edi\u202Etor\n ' }).name).toBe('Editor');
		expect(register({ redirect_uris }).name).toBe('An app');
	});

	it.each([
		[{}],
		[{ redirect_uris: [] }],
		[{ redirect_uris: ['https://a.example/cb', 'http://b.example/cb'] }],
		[null]
	])('is refused for %j', (body) => {
		expect(registerClient(body)).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
	});

	it('is refused when the id would not fit in an address', () => {
		const redirect_uris = Array.from(
			{ length: 10 },
			(_, i) => `https://assistant.example/${i}${'x'.repeat(300)}`
		);
		expect(registerClient({ redirect_uris })).toMatchObject({ error: 'invalid_client_metadata' });
	});
});

describe('an app with a document', () => {
	const id = 'https://assistant.example/client.json';
	const document = {
		client_id: id,
		client_name: 'Assistant',
		redirect_uris: ['https://assistant.example/callback']
	};

	it('is described by it, with the host it came from', () => {
		expect(readClientDocument(id, document)).toEqual({
			id,
			name: 'Assistant',
			redirectUris: ['https://assistant.example/callback'],
			verifiedHost: 'assistant.example'
		});
	});

	it('is refused when the document speaks for another address, or says too little', () => {
		expect(readClientDocument('https://evil.example/c.json', document)).toBeNull();
		expect(readClientDocument(id, { ...document, client_name: undefined })).toBeNull();
		expect(readClientDocument(id, { ...document, redirect_uris: ['javascript:x'] })).toBeNull();
		expect(readClientDocument(id, null)).toBeNull();
	});

	it('is fetched once for the page and its answer, and again after a failure', async () => {
		fetchClientDocument.mockResolvedValueOnce(null).mockResolvedValue(document);
		expect(await findClient(id, 0)).toBeNull();
		expect((await findClient(id, 0))?.name).toBe('Assistant');
		expect((await findClient(id, 1000))?.name).toBe('Assistant');
		expect(fetchClientDocument).toHaveBeenCalledTimes(2);
		await findClient(id, 60 * 60 * 1000);
		expect(fetchClientDocument).toHaveBeenCalledTimes(3);
	});

	it.each([
		'http://assistant.example/client.json',
		'https://assistant.example/',
		'https://assistant.example',
		'https://assistant.example:8443/client.json',
		'https://user@assistant.example/client.json',
		'https://assistant.example/a/../client.json',
		'https://assistant.example/client.json#x',
		'https://localhost/client.json',
		'https://database/client.json',
		'https://169.254.169.254/client.json',
		'https://[::1]/client.json'
	])('is never fetched from %s', async (address) => {
		expect(clientDocumentUrl(address)).toBeNull();
		expect(await findClient(address)).toBeNull();
		expect(fetchClientDocument).not.toHaveBeenCalled();
	});

	it('is not fetched from a public name that leads inside', () => {
		const answer = (addresses: { address: string; family: number }[], all = false) => {
			const done = vi.fn();
			publicOnlyLookup((_host, cb) => cb(null, addresses))('assistant.example', { all }, done);
			return done.mock.calls[0];
		};
		const open = { address: '93.184.216.34', family: 4 };
		const inside = { address: '172.18.0.2', family: 4 };
		expect(answer([open])).toEqual([null, open.address, 4]);
		expect(answer([open], true)).toEqual([null, [open]]);
		// One private address is enough: which one gets used is not ours to pick.
		expect(answer([open, inside])[0]).toBeInstanceOf(Error);
		expect(answer([])[0]).toBeInstanceOf(Error);
	});
});
