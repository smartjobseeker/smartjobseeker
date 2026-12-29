/**
 * The letters in the circle that stands for a person: the first letter of the
 * first and last word of their name ("Anna van der Berg" is AB). A one-word
 * name gives one letter, and so does an email, for someone without a name.
 */
export function initials(person: { name?: string | null; email: string }): string {
	// A word counts from its first letter, so "(Acme)" is an A and "-" is nothing.
	const letters = (person.name ?? '')
		.split(/\s+/)
		.map((word) => /[\p{L}\p{N}]\p{M}*/u.exec(word)?.[0])
		.filter((letter) => letter !== undefined);

	const shown =
		letters.length > 1
			? `${letters[0]}${letters[letters.length - 1]}`
			: (letters[0] ?? person.email.charAt(0));
	return shown.toUpperCase();
}
