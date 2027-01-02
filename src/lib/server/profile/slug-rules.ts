/**
 * Which words a profile's address (`/p/<slug>`) may not be.
 *
 * Anyone with an account picks their own, and the page stands on this server's
 * domain, so an address that reads as the service itself would lend it to
 * whoever took it: "account-security", "support", "sign-in". Refused is an
 * address that starts with such a word or is made of them alone, so
 * "jane-security-engineer" is fine, and one with the service's name in it.
 *
 * Digits alone are refused too: a profile without an address is found by its
 * number (`getProfileForPublicPage`).
 */

const SERVICE_WORDS = new Set(
	(
		'abuse account accounts admin administrator api auth billing contact dashboard customer email ' +
		'help helpdesk invoice legal login logout mail moderator noreply official password payment ' +
		'payments postmaster privacy register registration security signin signup sjs staff status ' +
		'subscription support system team terms verification verify webmaster'
	).split(' ')
);

/** Words that are nobody's on their own, and complete one of the above. */
const FILLER_WORDS = new Set(
	(
		'app center centre client desk free in member members my new no of on online page portal reply ' +
		'reset secure service services settings sign site tech technical the up update user users web ' +
		'website your'
	).split(' ')
);

/** Two words that only together are the service's. */
const SERVICE_PHRASES = [
	'sign-in',
	'sign-up',
	'log-in',
	'no-reply',
	'help-desk',
	'customer-service'
];

/** Why this address cannot be had, or null. `slug` as it is stored: lowercase, with hyphens. */
export function slugRefusal(slug: string): string | null {
	if (/^\d+$/.test(slug)) return 'The address needs at least one letter';
	if (slug.replaceAll('-', '').includes('smartjobseeker') || readsAsTheService(slug)) {
		return 'This address is kept for the service itself. Please choose another one';
	}
	return null;
}

function readsAsTheService(slug: string): boolean {
	const words = slug.split('-').filter((word) => word && !/^\d+$/.test(word));
	if (SERVICE_WORDS.has(words[0]) || SERVICE_PHRASES.includes(words.slice(0, 2).join('-'))) {
		return true;
	}
	return (
		words.every((word) => SERVICE_WORDS.has(word) || FILLER_WORDS.has(word) || word === 'log') &&
		(words.some((word) => SERVICE_WORDS.has(word)) ||
			SERVICE_PHRASES.some((phrase) => words.join('-').includes(phrase)))
	);
}
