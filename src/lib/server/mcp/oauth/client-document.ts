/**
 * Fetch a Client ID Metadata Document: the page an app publishes about itself,
 * whose address is its client id (`https://claude.ai/oauth/...`).
 *
 * The address comes from whoever wrote the link, so this is our server fetching
 * a stranger's URL, from inside a network with a database on it. Checking the
 * name is not enough, because a public name can resolve to a private address,
 * and can resolve differently the second time. The check therefore sits in the
 * lookup of the connection itself: the address that passed is the address that
 * is connected to. No redirects, since a redirect is a second URL nobody
 * checked.
 */

import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import type { LookupFunction } from 'node:net';
import { checkPublicHttpUrl, isPrivateAddress } from '#lib/server/net/public-url.ts';

const TIMEOUT_MS = 5000;
const MAX_BYTES = 32 * 1024;

type ResolveAll = (
	hostname: string,
	callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void
) => void;

const resolveAll: ResolveAll = (hostname, callback) => dnsLookup(hostname, { all: true }, callback);

/** A `lookup` for a connection that refuses a name with any private address. */
export function publicOnlyLookup(resolve: ResolveAll = resolveAll): LookupFunction {
	return (hostname, options, callback) => {
		resolve(hostname, (err, addresses) => {
			if (err) return callback(err, '', 0);
			if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
				return callback(new Error('That name does not lead to a public address.'), '', 0);
			}
			if (options.all) return callback(null, addresses);
			callback(null, addresses[0].address, addresses[0].family);
		});
	};
}

/** The address of a client document, or null when it is not one we would fetch. */
export function clientDocumentUrl(clientId: string): URL | null {
	if (clientId.length > 500 || !clientId.startsWith('https://')) return null;
	const checked = checkPublicHttpUrl(clientId);
	if (!checked.ok) return null;
	const { url } = checked;
	if (url.username || url.password || url.port || clientId.includes('#')) return null;
	// A path is required, and the address has to be written the way it is
	// fetched, or two spellings of one id would be two apps.
	if (url.pathname === '/' || url.href !== clientId) return null;
	return url;
}

/** The parsed JSON, or null for every way it can go wrong. */
export function fetchClientDocument(url: URL): Promise<unknown> {
	return new Promise((resolve) => {
		const req = request(
			url,
			{
				agent: false,
				lookup: publicOnlyLookup(),
				signal: AbortSignal.timeout(TIMEOUT_MS),
				headers: { accept: 'application/json', 'user-agent': 'smart-job-seeker' }
			},
			(res) => {
				if (res.statusCode !== 200) {
					res.destroy();
					return resolve(null);
				}
				const chunks: Buffer[] = [];
				let size = 0;
				res.on('data', (chunk: Buffer) => {
					size += chunk.length;
					if (size > MAX_BYTES) {
						res.destroy();
						return resolve(null);
					}
					chunks.push(chunk);
				});
				res.on('error', () => resolve(null));
				res.on('end', () => {
					try {
						resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
					} catch {
						resolve(null);
					}
				});
			}
		);
		req.on('error', (e) => {
			console.warn(`[mcp-oauth] could not read the client document on ${url.host}:`, e.message);
			resolve(null);
		});
		req.end();
	});
}
