/**
 * A recipient as the log may have it. A relay address is a secret of its
 * profile: a mail sent to it can answer a sign-in an import is waiting on.
 */
export function loggedRecipient(recipient: string): string {
	return recipient.replace(/verify-[^@\s]*/gi, 'verify-…');
}

/**
 * A sender as the log may have it: the domain, which says what kind of mail it
 * was. The whole address is in `inbound_emails`, which is pruned and the log is
 * not (SEC-017).
 */
export function loggedSender(from: string): string {
	const domain = /@([^@\s<>"]+)/.exec(from)?.[1];
	return domain ? `…@${domain}` : 'an address without a domain';
}
