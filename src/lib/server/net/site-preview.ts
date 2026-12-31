/**
 * What a web address says about itself: the site's name and its description,
 * shown before somebody adds it as a job site, so they see it is the right one.
 *
 * This is our server opening an address a user typed, so every address it opens,
 * redirects included, has to be a public one, checked again in the lookup of
 * the connection (`publicOnlyLookup`). Only the name and the description leave
 * this file, as plain text.
 */
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { loadHtml } from '#lib/server/html/load.ts';
import { publicOnlyLookup } from '#lib/server/mcp/oauth/client-document.ts';
import { checkPublicHttpUrl } from './public-url.ts';

export interface SitePreview {
	name: string | null;
	description: string | null;
}

/** For all of it, redirects included. */
const TIMEOUT_MS = 6000;
const MAX_REDIRECTS = 3;
/** The name and description are in the head, so the rest is not read. */
const MAX_BYTES = 256 * 1024;
const MAX_NAME = 120;
const MAX_DESCRIPTION = 240;

/** An address we would open, or null: public, on the usual port, no sign-in in it. */
function openable(raw: string): URL | null {
	const checked = checkPublicHttpUrl(raw);
	if (!checked.ok) return null;
	const { url } = checked;
	return url.username || url.password || url.port ? null : url;
}

function open(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
	return new Promise((resolve, reject) => {
		const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
		const req = request(
			url,
			{
				agent: false,
				lookup: publicOnlyLookup(),
				signal,
				headers: {
					accept: 'text/html',
					'accept-language': 'en',
					'accept-encoding': 'identity',
					'user-agent': 'smart-job-seeker'
				}
			},
			resolve
		);
		req.on('error', reject);
		req.end();
	});
}

/** The page up to the end of its head. */
async function readHead(res: IncomingMessage): Promise<string> {
	const charset = /charset="?([\w-]+)/i.exec(res.headers['content-type'] ?? '')?.[1];
	let decoder: TextDecoder;
	try {
		decoder = new TextDecoder(charset ?? 'utf-8');
	} catch {
		decoder = new TextDecoder();
	}
	let html = '';
	let size = 0;
	// Leaving the loop closes the connection.
	for await (const chunk of res as AsyncIterable<Buffer>) {
		size += chunk.length;
		html += decoder.decode(chunk, { stream: true });
		if (size >= MAX_BYTES || /<\/head/i.test(html)) break;
	}
	return html.slice(0, MAX_BYTES);
}

function tidy(text: string | undefined, max: number): string | null {
	const line = text?.replace(/\s+/g, ' ').trim();
	if (!line) return null;
	return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

export function readSitePreview(html: string): SitePreview {
	const $ = loadHtml(html);
	const meta = (name: string) =>
		$(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content');
	return {
		name: tidy(meta('og:site_name') || $('title').first().text() || meta('og:title'), MAX_NAME),
		description: tidy(meta('description') || meta('og:description'), MAX_DESCRIPTION)
	};
}

/** Null when the site can't be read, which many refuse to a server. */
export async function fetchSitePreview(address: string): Promise<SitePreview | null> {
	const signal = AbortSignal.timeout(TIMEOUT_MS);
	let url = openable(address);
	try {
		for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
			const res = await open(url, signal);
			const status = res.statusCode ?? 0;
			if (status >= 300 && status < 400 && res.headers.location) {
				res.destroy();
				url = openable(new URL(res.headers.location, url).href);
				continue;
			}
			if (status !== 200 || !/html/i.test(res.headers['content-type'] ?? '')) {
				res.destroy();
				return null;
			}
			const preview = readSitePreview(await readHead(res));
			return preview.name || preview.description ? preview : null;
		}
	} catch {
		// Refused, too slow or no such site: there is nothing to show.
	}
	return null;
}
