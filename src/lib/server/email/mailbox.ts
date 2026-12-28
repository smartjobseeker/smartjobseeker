/**
 * Which mailbox an address arrives in, however it was written, and whose
 * domain it is on.
 *
 * `name+tag@` arrives at `name@`, so one mailbox has any number of addresses.
 * An allowance or a limit per address is then none at all (SEC-024, SEC-025).
 */
import { z } from 'zod';

/** Providers that ignore more than a tag, each with the names it goes by. */
const PROVIDERS: { domains: string[]; ignored: RegExp }[] = [
	{ domains: ['gmail.com', 'googlemail.com'], ignored: /\./g },
	{ domains: ['proton.me', 'protonmail.com', 'pm.me'], ignored: /[._-]/g }
];

/** The two halves of an address, in lower case; null when it is not one. */
function split(address: string): { local: string; domain: string } | null {
	const plain = address.trim().toLowerCase();
	const at = plain.lastIndexOf('@');
	const domain = plain.slice(at + 1).replace(/\.$/, '');
	if (at < 1 || !domain) return null;
	return { local: plain.slice(0, at), domain };
}

/** Every domain that is the same provider's as this one, itself included. */
export function sameProviderDomains(domain: string): string[] {
	return PROVIDERS.find((p) => p.domains.includes(domain))?.domains ?? [domain];
}

/** The one spelling all addresses of a mailbox share. For comparing, never for sending. */
export function mailboxOf(address: string): string {
	const parts = split(address);
	if (!parts) return address.trim().toLowerCase();
	const provider = PROVIDERS.find((p) => p.domains.includes(parts.domain));
	let local = parts.local.replace(/\+.*$/, '');
	if (provider) local = local.replace(provider.ignored, '');
	return `${local || parts.local}@${provider?.domains[0] ?? parts.domain}`;
}

/** Second levels under a country's own name that anyone registers below: `acme.co.uk`. */
const SHARED_SECOND_LEVEL = new Set(
	'ac asso co com edu gob gouv gov gen go idv ind info ltd me mil ne net nom nhs or org plc sch web'.split(
		' '
	)
);

/**
 * The domain somebody registered: `a.acme.io` and `b.acme.io` are one owner's.
 * Read off the name's shape rather than the public suffix list, which is
 * enough for a limit; a name it reads too wide shares that limit.
 */
export function registeredDomain(address: string): string | null {
	const domain = split(address)?.domain;
	if (!domain) return null;
	const labels = domain.split('.');
	const [second, top] = labels.slice(-2);
	const keep = labels.length > 2 && top.length === 2 && SHARED_SECOND_LEVEL.has(second) ? 3 : 2;
	return labels.slice(-keep).join('.');
}

/**
 * Where so many people have their mail that a daily number for the domain would
 * stop strangers from each other's doing. Each of these asks something of its
 * own before it hands out a mailbox. A provider that is missing gets the limit
 * everyone else has, which is no harm.
 */
const PUBLIC_PROVIDERS = new Set(
	`gmail.com googlemail.com outlook.com hotmail.com live.com msn.com passport.com
	yahoo.com ymail.com rocketmail.com aol.com icloud.com me.com mac.com
	proton.me protonmail.com pm.me fastmail.com zoho.com zohomail.eu mail.com
	tutanota.com tuta.com tuta.io posteo.de posteo.net mailbox.org hey.com
	gmx.com gmx.net gmx.de gmx.at gmx.ch web.de t-online.de freenet.de
	orange.fr wanadoo.fr free.fr sfr.fr laposte.net
	libero.it virgilio.it tiscali.it alice.it tim.it
	ziggo.nl kpnmail.nl planet.nl hetnet.nl home.nl xs4all.nl telenet.be skynet.be proximus.be
	bluewin.ch btinternet.com sky.com virginmedia.com talktalk.net
	telia.com sapo.pt seznam.cz email.cz centrum.cz wp.pl o2.pl onet.pl interia.pl abv.bg ukr.net
	yandex.ru yandex.com mail.ru rambler.ru
	comcast.net verizon.net att.net sbcglobal.net bellsouth.net cox.net charter.net
	shaw.ca rogers.com sympatico.ca bigpond.com optusnet.com.au xtra.co.nz
	uol.com.br bol.com.br terra.com.br rediffmail.com
	qq.com foxmail.com 163.com 126.com sina.com naver.com daum.net hanmail.net`.split(/\s+/)
);
/**
 * Those with a name per country, each written out: a pattern would also take
 * the names under other countries, which are anybody's to register.
 */
const PER_COUNTRY: Record<string, string> = {
	hotmail: 'at be ca ch co.jp co.uk com.ar com.br de dk es fi fr gr it nl no se',
	live: 'at be ca cl co.uk co.za com.ar com.au com.mx com.pt de dk fr ie it jp nl no se',
	outlook:
		'at be cl co.id co.il co.th com.ar com.au com.br com.gr com.tr com.vn cz de dk es fr hu ie in it jp kr pt sa sk',
	yahoo:
		'at be ca ch co.id co.in co.jp co.nz co.uk co.za com.ar com.au com.br com.hk com.mx com.my com.ph com.sg com.tr com.tw com.vn de dk es fr gr ie in it nl no pl ro se'
};
for (const [name, countries] of Object.entries(PER_COUNTRY)) {
	for (const country of countries.split(' ')) PUBLIC_PROVIDERS.add(`${name}.${country}`);
}

export const isPublicMailProvider = (domain: string): boolean => PUBLIC_PROVIDERS.has(domain);

/**
 * One plain address, as better-auth reads one. What a request calls an address
 * may be a list of them, or a letter: check before looking it up or mailing it.
 */
export const isAddress = (value: unknown): value is string => z.email().safeParse(value).success;
