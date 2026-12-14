/**
 * A removal list and the ways its details turn up in stored text, for the
 * tests that hold the database's filter against the matcher: here without a
 * database, and in the cloud tree with Postgres running the expression.
 *
 * Everyone in it is invented.
 */
import type { RemovalEntry } from '../person-removal';

export const SPELLING_LIST: RemovalEntry[] = [
	{
		names: ['Dana Reyes', 'Zoë Müller', "Liam O'Connor", 'Anne-Marie Dubois'],
		emails: ['dana.reyes@acme.io'],
		phones: ['07700 900123'],
		texts: ['linkedin.com/in/danareyes', 'Reyes & Partners']
	},
	{ names: ['Ann Lee'], emails: [], phones: ['+44 7700 900456'], texts: [] }
];

/** Every way a listed detail can be written that the matcher removes. */
export const SPELLINGS = [
	'Contact Dana Reyes for details',
	'DANA   REYES',
	'contact dana\n  reyes',
	'By Dana&nbsp;Reyes today',
	'By Dana\u00a0Reyes today',
	'By Dana&#160;Reyes today',
	'By <b>Dana</b> <b>Reyes</b> today',
	'<span class="first">Dana</span>\n<span class="last">Reyes</span>',
	'Dana<br>Reyes',
	'Dana Reyes',
	'Line one\nDana Reyes',
	'Ask Zoë Müller.',
	'Ask ZOË MÜLLER.',
	'Ask Zoe\u0308 Mu\u0308ller.',
	"ask Liam O'Connor",
	'ask Liam O’Connor',
	'ask Liam O&#39;Connor',
	'ask Liam O&rsquo;Connor',
	'ask Anne-Marie Dubois',
	'ask Anne‑Marie Dubois',
	'ask Anne–Marie Dubois',
	'ask Ann Lee',
	'mail DANA.REYES@ACME.IO today',
	'<a href="mailto:dana.reyes@acme.io">mail</a>',
	'dana.reyes&#64;acme.io',
	'dana.reyes(at)acme.io',
	'dana.reyes   [ at ]   acme.io',
	'call 07700 900 123',
	'call +44 (0)7700 90 01 23',
	'call 00447700900123',
	'call 07700.90.01.23',
	'(07700) 90 01 23',
	'call +44&nbsp;7700&nbsp;900&nbsp;123',
	'call 07700\u00a0900\u00a0123',
	'call 07700\n900 123',
	'https://wa.me/447700900123',
	'Mobile: 07700 900456',
	'https://www.LinkedIn.com/in/danareyes/',
	'By Reyes &amp; Partners',
	'By Reyes & Partners'
];
