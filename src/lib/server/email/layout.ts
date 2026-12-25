/**
 * How every mail the app sends looks: one column with the name on top, a
 * white card, and the same type, colours, links and buttons in each.
 *
 * Tables and inline styles, no pictures, no web fonts and no stylesheet: a
 * mail has to look the same in a program that drops a `<style>` and blocks
 * remote images, and still read well when it is kept for years.
 *
 * A mail is written with bare tags (`<p>`, `<ul>`, `<a href>`) and gets its
 * styles here. Anything from outside goes through `escapeHtml`, and plain
 * text that may hold a web address through `linkify`: not every mail program
 * makes a link of an address by itself, so an address in the text has to be
 * one already.
 */

import { getEnv } from '#lib/tools/get-env.ts';

export const APP_NAME = 'Smart Job Seeker';

export const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
export const INK = '#1f2933';
export const MUTED = '#52606d';
export const RULE = '#d9e2ec';
/** The app's own primary colour (`--dash-primary`). */
export const ACCENT = '#4f46e5';
export const PAGE = '#f5f7fa';

export function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** The full address of a page of this instance. */
export function appLink(path: string): string {
	return `${getEnv('SJS_APP_URL_HOST', 'http://localhost:5173').replace(/\/+$/, '')}${path}`;
}

/** This instance's host, which tells mail from preview and production apart. */
export function instanceName(): string {
	return getEnv('SJS_APP_URL_HOST', '').replace(/^https?:\/\//, '') || 'sjs';
}

/** What ends a sentence after an address, and is not part of it. */
const AFTER_ADDRESS = new Set(['.', ',', ';', ':', '!', '?', "'", '*']);

/** Where the address in `url` ends: before a full stop, or a bracket it did not open. */
function addressEnd(url: string): number {
	let end = url.length;
	let unopened = 0;
	for (const c of url) {
		if (c === '(') unopened--;
		else if (c === ')') unopened++;
	}
	while (end > 0) {
		const last = url[end - 1];
		if (last === ')' && unopened > 0) unopened--;
		else if (!AFTER_ADDRESS.has(last)) break;
		end--;
	}
	return end;
}

/** Plain text as HTML: nothing in it read as markup, and every web address a link. */
export function linkify(text: string): string {
	let out = '';
	let last = 0;
	for (const match of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
		const url = match[0].slice(0, addressEnd(match[0]));
		// Only "https://" and punctuation: nowhere to go.
		if (!/^https?:\/\/[^/?#]/i.test(url)) continue;
		out += escapeHtml(text.slice(last, match.index)) + link(url, url);
		last = match.index + url.length;
	}
	return out + escapeHtml(text.slice(last));
}

/** A link inside a sentence. */
export function link(href: string, label: string): string {
	return `<a href="${escapeHtml(href)}" style="color:${ACCENT};word-break:break-word;">${escapeHtml(label)}</a>`;
}

/** The one thing a mail asks for, on a line of its own. */
export function button(href: string, label: string): string {
	return `<p style="margin:0 0 16px 0;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 20px;background-color:${ACCENT};color:#ffffff;text-decoration:none;border-radius:6px;font-size:15px;font-weight:600;">${escapeHtml(label)}</a></p>`;
}

/** Facts under each other, name and value. Both are plain text. */
export function details(rows: Array<[name: string, value: string]>): string {
	const cells = rows
		.map(
			([name, value]) => `<tr>
            <td valign="top" style="padding:8px 16px;color:${MUTED};">${escapeHtml(name)}</td>
            <td valign="top" style="padding:8px 16px;word-break:break-word;" align="right">${escapeHtml(value)}</td>
          </tr>`
		)
		.join('\n          ');
	return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px 0;background:${PAGE};border-radius:4px;${FONT};font-size:14px;line-height:1.5;color:${INK};">
          ${cells}
        </table>`;
}

/** Set apart in a frame of its own, under a small title. `html` is HTML. */
export function panel(title: string, html: string): string {
	return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px 0;border:1px solid ${RULE};border-left:4px solid ${ACCENT};border-radius:4px;">
          <tr><td style="padding:16px 20px 6px 20px;${FONT};font-size:14px;line-height:1.5;color:${INK};">
            ${smallTitle(title)}
            ${html}
          </td></tr>
        </table>`;
}

export function smallTitle(title: string): string {
	return `<p style="margin:0 0 8px 0;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:${MUTED};">${escapeHtml(title)}</p>`;
}

const TAG_STYLES: Record<string, string> = {
	p: 'margin:0 0 14px 0;',
	ul: 'margin:0 0 14px 0;padding-left:22px;',
	ol: 'margin:0 0 14px 0;padding-left:22px;',
	li: 'margin:0 0 6px 0;',
	blockquote: `margin:0 0 14px 0;padding:0 0 0 12px;border-left:3px solid ${RULE};color:${MUTED};`
};

/** The styles of the bare tags in a mail's body. Sizes come from what is around them. */
function styleBareTags(html: string): string {
	return html
		.replace(
			/<(p|ul|ol|li|blockquote)>/g,
			(_, tag: string) => `<${tag} style="${TAG_STYLES[tag]}">`
		)
		.replace(/<a (href="[^"]*")>/g, `<a style="color:${ACCENT};" $1>`);
}

/** A white card. `html` may use bare tags. */
export function card(html: string): string {
	return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px 0;background:#ffffff;border:1px solid ${RULE};border-radius:8px;">
      <tr><td style="padding:24px 24px 10px 24px;${FONT};font-size:15px;line-height:1.5;color:${INK};">
        ${styleBareTags(html)}
      </td></tr>
    </table>`;
}

export function heading(text: string): string {
	return `<h2 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;color:${INK};">${escapeHtml(text)}</h2>`;
}

/** The page the cards stand on, with the app's name above them. `footer` is HTML. */
export function mailPage(content: string, footer?: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin:0;padding:0;background:${PAGE};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE};">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
      <tr><td align="left" style="padding:0 0 12px 4px;${FONT};font-size:16px;font-weight:700;color:${ACCENT};">${APP_NAME}</td></tr>
      <tr><td align="left">
    ${content}
      </td></tr>${
				footer
					? `
      <tr><td align="left" style="padding:4px 4px 0 4px;${FONT};font-size:13px;line-height:1.5;color:${MUTED};">
        ${styleBareTags(footer)}
      </td></tr>`
					: ''
			}
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/**
 * A whole mail: a heading, and what it says under it in one card.
 *
 * @param title  Plain text.
 * @param body   HTML, in bare tags.
 * @param footer HTML below the card, for what is good to know but not the message.
 */
export function mailHtml({
	title,
	body,
	footer
}: {
	title: string;
	body: string;
	footer?: string;
}): string {
	return mailPage(card(`${heading(title)}\n        ${body}`), footer);
}
