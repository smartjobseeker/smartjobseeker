/**
 * Errors that quote the model.
 *
 * A provider that refuses its model's answer, and a parser that cannot read
 * one, put the whole answer in the error's message. That is text written from
 * somebody's profile, and an error message travels: to Sentry, to the container
 * log, to a trace. What went wrong stands in front of the quote, so the quote is
 * cut off there. The stored record of the call (`ai_chats.error`) keeps it.
 */

/** What each kind of error writes right before it starts quoting. */
const QUOTE_STARTS =
	/failed_generation\\*"\s*:|Failed to parse\. Text:|Could not parse output:|unrecognised \S{1,100} envelope:/;

/** The message up to where it quotes an answer; any other message as it is. */
export function withoutQuotedAnswer(message: string): string {
	const quote = QUOTE_STARTS.exec(message);
	return quote ? `${message.slice(0, quote.index + quote[0].length)} …` : message;
}

/** The same for an error's stack, which has the message above its frames. */
export function stackWithoutQuotedAnswer(error: Error): string | undefined {
	const said = withoutQuotedAnswer(error.message);
	const stack = error.stack?.replace(error.message, () => said);
	// One without the message in it holds an older one, and loses its frames
	// rather than keep a quote.
	return stack === undefined || stack.includes(said) ? stack : withoutQuotedAnswer(stack);
}

/** How deep a logged value is read. Nothing the app logs is nested further. */
const MAX_DEPTH = 8;

/** Every string in a logged value, cut the same way. Class instances stay as they are. */
export function withoutQuotedAnswers<T>(value: T, depth = 0): T {
	if (typeof value === 'string') return withoutQuotedAnswer(value) as T;
	if (!value || typeof value !== 'object' || depth >= MAX_DEPTH) return value;
	if (Array.isArray(value)) {
		return value.map((item) => withoutQuotedAnswers(item, depth + 1)) as T;
	}
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) return value;
	return Object.fromEntries(
		Object.entries(value).map(([key, item]) => [key, withoutQuotedAnswers(item, depth + 1)])
	) as T;
}
