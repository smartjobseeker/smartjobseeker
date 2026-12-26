/**
 * A recipient as the log may have it. A relay address is a secret of its
 * profile: a mail sent to it can answer a sign-in an import is waiting on.
 */
export function loggedRecipient(recipient: string): string {
	return recipient.replace(/verify-[^@\s]*/gi, 'verify-…');
}
