/**
 * The people on an application, as the page and the server both see them
 * (`people` and `application_people` in schema.ts; the database side is
 * $lib/server/applications/people.ts).
 */
import { contactRoleValues, type ContactRole } from '#lib/application-records.ts';

/** A person as the application page shows them. */
export interface ApplicationPerson {
	id: number;
	name: string;
	organisation: string | null;
	job_title: string | null;
	email: string | null;
	phone: string | null;
	links: string[];
	note: string | null;
	/** What they are on this application. */
	role: ContactRole | null;
	/** The other applications they are on, for "also on". */
	elsewhere: { id: number; label: string; role: ContactRole | null }[];
}

/** The details a person carries, as typed into the form or sent by an agent. */
export interface PersonFields {
	name: string;
	organisation: string | null;
	job_title: string | null;
	email: string | null;
	phone: string | null;
	links: string[];
	note: string | null;
}

export const PERSON_LIMITS = {
	name: 200,
	organisation: 200,
	job_title: 200,
	email: 320,
	phone: 50,
	note: 2000,
	link: 2048,
	links: 10
} as const;

export function isContactRole(value: unknown): value is ContactRole {
	return typeof value === 'string' && contactRoleValues.includes(value);
}

/**
 * A name reduced to what two spellings of it share: lower case, accents
 * dropped, punctuation and runs of space made one space. "José  van der Berg"
 * and "jose van der berg" are one name.
 */
export function normalisePersonName(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/**
 * The person a name on a timeline entry stands for, among the people on the
 * same application, or null.
 *
 * Entries name people as they were spoken of, which is often a first name
 * alone, so a first name finds a person when exactly one of them has it. A
 * full name has to be the whole name. A spelling the transcript got wrong
 * finds nobody, and that is the right answer: a wrong match would put one
 * person's details under another's name.
 */
export function matchPerson<T extends { name: string }>(name: string, people: T[]): T | null {
	const wanted = normalisePersonName(name);
	if (!wanted) return null;
	const whole = people.filter((p) => normalisePersonName(p.name) === wanted);
	if (whole.length === 1) return whole[0];
	if (whole.length > 1 || wanted.includes(' ')) return null;
	const first = people.filter((p) => normalisePersonName(p.name).split(' ')[0] === wanted);
	return first.length === 1 ? first[0] : null;
}

/** What a link is, by its host, for its label on the card. */
export function linkLabel(url: string): string {
	let host: string;
	try {
		host = new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return url;
	}
	if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'LinkedIn';
	if (host === 'github.com') return 'GitHub';
	if (host === 'x.com' || host === 'twitter.com') return 'X';
	return host;
}

/**
 * A phone number as a `tel:` address: the digits and a leading plus. The "(0)"
 * in "+31 (0)6 …" is dialled only without the country code, so it goes. The
 * country code may stand in brackets itself: "(+31) 6 …".
 */
export function telHref(phone: string): string {
	const prefix = /^[\s(]*(\+|00)/.exec(phone)?.[1];
	const dialled = prefix ? phone.replace(/\(\s*0\s*\)/, '') : phone;
	return `tel:${prefix === '+' ? '+' : ''}${dialled.replace(/\D/g, '')}`;
}
