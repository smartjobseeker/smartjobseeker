import { LETTER_TYPE_LABELS } from './letter-label.ts';

/**
 * What the buttons on a text's page ask the assistant, in the chat, as the
 * user. Shared with the server, which has to know a message was a button: the
 * text's timeline shows what the user asked for a version, and only what they
 * typed is theirs.
 */
export type AssistantRequest = 'draft' | 'advice' | 'review';

const REQUESTS: Record<AssistantRequest, (noun: string) => string> = {
	draft: (noun) => `Write a first draft of this ${noun}.`,
	advice: (noun) => `What should go in this ${noun}? Give me advice, don't write it yet.`,
	review: (noun) =>
		`Review the latest version of this ${noun}: what works, and what would you change?`
};

export function assistantRequest(request: AssistantRequest, noun: string): string {
	return REQUESTS[request](noun);
}

const NOUNS = [
	...Object.values(LETTER_TYPE_LABELS).map((label) => label.toLowerCase()),
	'answer',
	'cheat sheet',
	'story',
	'post'
];

const SENT = new Set(
	NOUNS.flatMap((noun) => Object.values(REQUESTS).map((wording) => wording(noun)))
);

export function isAssistantRequest(message: string): boolean {
	return SENT.has(message.trim());
}
