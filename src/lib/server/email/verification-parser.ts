/**
 * Email Verification Parser
 *
 * Extracts verification codes and links from forwarded emails.
 * Uses pattern matching first (fast, no cost), falls back to LLM if needed.
 */

import { type AnyNode, hasChildren, isText } from 'domhandler';
import { loadHtml } from '../html/load';
import { htmlToPlainText } from '../html/to-text';

export interface ParsedVerification {
	code?: string;
	link?: string;
	confidence: 'high' | 'medium' | 'low';
}

/**
 * How much of a message the patterns below read.
 *
 * A relay address takes mail from anyone who knows it, and a body can be as
 * large as the webhook's request. A message that carries a sign-in code is a
 * few thousand characters of text, with the code near the top, so the text is
 * cut at a length no real one reaches before any pattern runs over it. The
 * patterns were written for such messages, and several took time that grew
 * with the square of a long run of spaces or of `http://`.
 */
const MAX_PATTERN_CHARS = 20_000;
const MAX_HTML_CHARS = 1_000_000;
const MAX_SUBJECT_CHARS = 500;
/** How many links of a message are weighed, and how much text in and around each. */
const MAX_LINKS = 300;
const MAX_LINK_TEXT_CHARS = 2_000;
const MAX_LINK_TEXT_NODES = 1_000;

/** One address as it stands in text: from its scheme to the next space, quote or bracket. */
const URL_RUN = /https?:\/\/[^\s"'<>]+/gi;

/**
 * Known verification link URL patterns, each tried on one address at a time.
 * Order matters: more specific patterns first.
 *
 * A third pattern stood beside these, for addresses in angle brackets. It
 * never produced a link, because what it matched kept its brackets and so
 * never parsed as a URL; `extractCtaLink` is where bracketed addresses are
 * read.
 *
 * They are anchored and run on a single address (`URL_RUN`), not searched
 * through the whole text. Searched, each started over at every `http://` of a
 * text without spaces and read to its end every time.
 */
const VERIFICATION_URL_PATTERNS = [
	// Common verification/auth URL patterns
	/^https?:\/\/[^\s"'<>]+(?:verify|confirm|validate|activate|auth|token|magic|login|signin|sign-in|one-time|otp|sso|callback)[^\s"'<>]*/i,
	// URLs with typical verification query params
	/^https?:\/\/[^\s"'<>]+[?&](?:code|token|key|otp|nonce|hash|signature|verify|confirm)=[^\s"'<>&]+/i
];

/**
 * Addresses wrapped in angle brackets (common in plain text emails):
 * `<https://...>`. Read with a search for each closing bracket instead of the
 * pattern `<(https?://[^>]+)>`: when no bracket is left, none of the later
 * openings can close either, and the reading stops.
 */
function angleBracketUrls(text: string): string[] {
	const urls: string[] = [];
	const opening = /<https?:\/\//gi;
	let open: RegExpExecArray | null;
	while ((open = opening.exec(text))) {
		const close = text.indexOf('>', opening.lastIndex);
		if (close === -1) break;
		if (close > opening.lastIndex) urls.push(text.slice(open.index + 1, close));
		opening.lastIndex = close + 1;
	}
	return urls;
}

/** A URL without the sentence punctuation that followed it. */
function trimTrailingPunctuation(url: string): string {
	let end = url.length;
	while (end > 0 && '.,;:!?)'.includes(url[end - 1])) end--;
	return url.slice(0, end);
}

/**
 * Patterns that indicate a URL is NOT a verification link
 * (unsubscribe, privacy policy, help, etc.)
 */
const LINK_EXCLUDE_PATTERNS = [
	/unsubscribe/i,
	/manage.?preferences/i,
	/privacy/i,
	/terms/i,
	/help/i,
	/support/i,
	/faq/i,
	/logo/i,
	/tracking/i,
	/pixel/i,
	/\.(?:png|jpg|jpeg|gif|svg|ico|css|js)(?:\?|$)/i,
	/^https?:\/\/static\./i, // Static asset subdomains (static.licdn.com, etc.)
	/^https?:\/\/cdn\./i, // CDN subdomains (cdn.example.com)
	/^https?:\/\/assets\./i, // Asset subdomains
	/^https?:\/\/media\./i // Media subdomains
];

/**
 * Patterns for extracting verification codes from email text.
 * Each pattern has a named capture group `code`.
 */
const CODE_PATTERNS = [
	// Between a label and its code stands one run of colons and whitespace,
	// written as one `[:\s]*`. As `\s*[:\s]*` the two halves shared every
	// space of a long run between them, in every possible way.
	// "Your verification code is: 123456" / "code: 123456"
	/(?:verification|security|login|sign.?in|one.?time|otp|2fa|two.?factor)\s*(?:code|pin|number)\s*(?:is|:)[:\s]*(?<code>\d{4,8})/i,
	// "Enter code 123456" / "Use code: 123456"
	/(?:enter|use|type|input|submit)\s+(?:the\s+)?(?:code|pin|number)[:\s]*(?<code>\d{4,8})/i,
	// "123456 is your verification code"
	/(?<code>\d{4,8})\s+is\s+your\s+(?:verification|security|login|one.?time)\s*(?:code|pin)/i,
	// "Code: 123456" (standalone)
	/^(?:code|pin|otp)[:\s]+(?<code>\d{4,8})\s*$/im,
	// Alphanumeric codes like "A1B-2C3" or "ABC123"
	/(?:verification|security|login)\s*(?:code|pin)\s*(?:is|:)[:\s]*(?<code>[A-Z0-9]{3,4}[-\s]?[A-Z0-9]{3,4})/i,
	// Standalone prominent number (6 digits, likely OTP) — lower confidence
	/\b(?<code>\d{6})\b/
];

/**
 * Extract verification data from email content.
 * Tries pattern matching first (fast), then LLM fallback (slower but handles unknown formats).
 * Without `askModel` only the patterns read it, which costs nothing.
 */
export async function parseVerificationEmail(
	subject: string | null,
	bodyText: string | null,
	bodyHtml: string | null,
	chargeTo: string | null = null,
	{ askModel = true }: { askModel?: boolean } = {}
): Promise<ParsedVerification | null> {
	// Strategy 1: Pattern matching (fast, no cost)
	const patternResult = parseWithPatterns(subject, bodyText, bodyHtml);
	if (patternResult) return patternResult;
	if (!askModel) return null;

	// Strategy 2: LLM extraction fallback (handles unknown email formats).
	// Its tokens are charged to `chargeTo`.
	const llmResult = await parseWithLLM(subject, bodyText, bodyHtml, chargeTo);
	if (llmResult) return llmResult;

	return null;
}

/**
 * Pattern-based extraction (synchronous, fast).
 */
function parseWithPatterns(
	subject: string | null,
	bodyText: string | null,
	bodyHtml: string | null
): ParsedVerification | null {
	subject = subject?.slice(0, MAX_SUBJECT_CHARS) ?? null;

	// Try plain text body first (cleaner, easier to parse)
	if (bodyText) {
		const result = extractFromText(bodyText.slice(0, MAX_PATTERN_CHARS), subject);
		if (result) return result;
	}

	// Fall back to HTML body (strip tags, then parse)
	if (bodyHtml) {
		const result = extractFromHtml(bodyHtml.slice(0, MAX_HTML_CHARS), subject);
		if (result) return result;
	}

	return null;
}

/**
 * Whether a mail may cost this account a model call. Anybody can mail a relay
 * address, so this asks what an import asks before it starts (SEC-091). Without
 * it the patterns above still read the mail, for nothing.
 */
async function maySpendOnMail(userId: string): Promise<boolean> {
	const { getSpendEligibility } = await import('#lib/server/account/spend-eligibility.ts');
	if (!(await getSpendEligibility(userId)).allowed) return false;
	const { getBalance } = await import('#lib/server/billing/credits.ts');
	return (await getBalance(userId, { background: true })).available > 0;
}

/**
 * LLM-based extraction fallback.
 * Sends email content to a fast model to extract verification codes/links.
 */
async function parseWithLLM(
	subject: string | null,
	bodyText: string | null,
	bodyHtml: string | null,
	chargeTo: string | null
): Promise<ParsedVerification | null> {
	try {
		// Lazy import to avoid circular dependencies and keep the module light
		const { generateChatCompletionCharged } = await import('#lib/server/llm/charged.ts');

		// Build a clean text representation (prefer plain text, fall back to stripped HTML)
		let emailContent = bodyText;
		if (!emailContent && bodyHtml) {
			emailContent = stripHtml(bodyHtml.slice(0, MAX_HTML_CHARS));
		}
		if (!emailContent) return null;
		if (chargeTo && !(await maySpendOnMail(chargeTo))) {
			console.warn(
				`[verification-parser] No pattern matched, and user ${chargeTo} may not spend on a model call now`
			);
			return null;
		}

		// Truncate to avoid large token usage
		const maxLen = 2000;
		if (emailContent.length > maxLen) {
			emailContent = emailContent.slice(0, maxLen);
		}

		const prompt = `Extract the verification code or verification/login link from this email. The email may contain a one-time code (OTP), a magic login link, an email verification link, or a confirmation URL.

Return ONLY a JSON object with these fields (omit fields that don't apply):
- "code": the verification code (string of digits or alphanumeric characters)
- "link": the verification or login URL (full URL string)

If you cannot find either a code or a link, return: {"code": null, "link": null}

Subject: ${subject || '(none)'}

Email body:
${emailContent}`;

		// Without a credit hold: one waits or refuses while other calls run, and a
		// mail that is not read now is not read again.
		const response = await generateChatCompletionCharged(
			chargeTo,
			[
				{
					role: 'system',
					content:
						'You extract verification codes and links from emails. Respond with only valid JSON, no explanation.'
				},
				{ role: 'user', content: prompt }
			],
			{ temperature: 0, maxTokens: 200, promptKey: 'verification_email' }
		);

		// Parse the response
		const jsonMatch = response.match(/\{[\s\S]*\}/);
		if (!jsonMatch) return null;

		const parsed = JSON.parse(jsonMatch[0]) as { code?: string | null; link?: string | null };
		if (!parsed.code && !parsed.link) return null;

		return {
			code: parsed.code || undefined,
			link: parsed.link || undefined,
			confidence: 'medium' // LLM extractions are medium confidence
		};
	} catch (error) {
		console.warn(
			'[verification-parser] LLM fallback failed:',
			error instanceof Error ? error.message : error
		);
		return null;
	}
}

/**
 * Extract verification data from plain text.
 */
function extractFromText(text: string, subject: string | null): ParsedVerification | null {
	const combinedText = subject ? `${subject}\n${text}` : text;

	// Try to extract a verification code
	const code = extractCode(combinedText);

	// Try to extract a verification link (keyword-matched URLs only)
	let link = extractLink(combinedText);

	// If no code AND no keyword-matched link, try a CTA link fallback.
	// Only do this when there's no code — if we have a code, a non-keyword
	// link is likely just navigation (logo, profile, app store) not verification.
	if (!code && !link && isVerificationContext(combinedText)) {
		link = extractCtaLink(combinedText);
	}

	if (!code && !link) return null;

	// Determine confidence
	let confidence: ParsedVerification['confidence'] = 'medium';
	if (code && isVerificationContext(combinedText)) {
		confidence = 'high';
	} else if (link && isVerificationContext(combinedText)) {
		confidence = 'high';
	}

	return { code: code || undefined, link: link || undefined, confidence };
}

/**
 * Extract verification data from HTML email body.
 */
function extractFromHtml(html: string, subject: string | null): ParsedVerification | null {
	// Extract links from href attributes (preserves full URLs)
	const links = extractLinksFromHtml(html);
	let verificationLink = links.find(
		(url) => isValidUrl(url) && isVerificationUrl(url) && !isExcludedUrl(url)
	);

	// Strip HTML to get text content for code extraction
	const text = stripHtml(html).slice(0, MAX_PATTERN_CHARS);
	const combinedText = subject ? `${subject}\n${text}` : text;
	const code = extractCode(combinedText);

	// If no code AND no keyword-matched link, try any non-excluded link as CTA.
	// Only do this when there's no code — if we have a code, a non-keyword
	// link is likely just navigation (logo, profile, app store) not verification.
	if (!code && !verificationLink && isVerificationContext(combinedText)) {
		verificationLink = links.find((url) => isValidUrl(url) && !isExcludedUrl(url));
	}

	if (!code && !verificationLink) return null;

	const confidence = isVerificationContext(combinedText) ? 'high' : 'medium';

	return {
		code: code || undefined,
		link: verificationLink || undefined,
		confidence
	};
}

/**
 * Extract a verification code from text.
 */
function extractCode(text: string): string | null {
	for (const pattern of CODE_PATTERNS) {
		const match = text.match(pattern);
		if (match?.groups?.code) {
			return match.groups.code.replace(/[-\s]/g, '').trim();
		}
	}
	return null;
}

/**
 * Extract a verification link from text.
 */
function extractLink(text: string): string | null {
	const runs = text.match(URL_RUN) ?? [];
	for (const pattern of VERIFICATION_URL_PATTERNS) {
		for (const run of runs) {
			const match = pattern.exec(run);
			if (!match) continue;
			const url = trimTrailingPunctuation(match[0]);
			if (isValidUrl(url) && isVerificationUrl(url) && !isExcludedUrl(url)) return url;
		}
	}
	return null;
}

/**
 * Extract the primary CTA (call-to-action) link from plain text.
 * Used when no keyword-matched link is found but the email context is clearly verification.
 * Looks for URLs in angle brackets (common in plain text emails) and picks the first
 * non-excluded one.
 */
function extractCtaLink(text: string): string | null {
	for (const url of angleBracketUrls(text)) {
		if (isValidUrl(url) && !isExcludedUrl(url)) {
			return url;
		}
	}
	// Also try bare URLs
	for (const run of text.match(URL_RUN) ?? []) {
		const url = trimTrailingPunctuation(run);
		if (isValidUrl(url) && !isExcludedUrl(url)) {
			return url;
		}
	}
	return null;
}

interface ScoredLink {
	url: string;
	score: number;
}

/**
 * The start of an element's text. Links can share one parent that holds the
 * whole message, and reading all of it for each of 40,000 links held the app
 * for a minute (SEC-083).
 */
function startOfText(node: AnyNode | null): string {
	let text = '';
	const todo = node ? [node] : [];
	for (let seen = 0; todo.length > 0 && seen < MAX_LINK_TEXT_NODES; seen++) {
		const next = todo.pop()!;
		if (isText(next)) text += next.data.slice(0, MAX_LINK_TEXT_CHARS);
		if (text.length >= MAX_LINK_TEXT_CHARS) break;
		if (hasChildren(next)) {
			const children = next.children.slice(0, MAX_LINK_TEXT_NODES);
			for (let i = children.length - 1; i >= 0; i--) todo.push(children[i]);
		}
	}
	return text.trim().toLowerCase();
}

/**
 * Extract and score all href URLs from HTML using Cheerio.
 * Each link is scored based on multiple signals:
 * - URL keywords (verify, confirm, auth, token, etc.)
 * - Anchor text (e.g. "Verify", "Confirm", "Click here")
 * - Button-like styling (inline styles, classes suggesting a CTA button)
 * - Whether the link wraps an image (logo/icon links score lower)
 * - Link position (links appearing after verification-related text score higher)
 *
 * Returns links sorted by score (highest first).
 */
function extractLinksFromHtml(html: string): string[] {
	try {
		const $ = loadHtml(html);
		const scored: ScoredLink[] = [];

		for (const el of $('a[href]').slice(0, MAX_LINKS)) {
			const $el = $(el);
			const href = $el.attr('href');
			if (!href || !href.startsWith('http')) continue;
			if (!isValidUrl(href) || isExcludedUrl(href)) continue;

			let score = 0;

			// URL keyword signals
			if (isVerificationUrl(href)) score += 10;

			// Anchor text signals
			const text = startOfText(el);
			const ctaPatterns = [
				/verify/i,
				/confirm/i,
				/validate/i,
				/activate/i,
				/sign\s*in/i,
				/log\s*in/i,
				/click\s*here/i,
				/enter\s*code/i,
				/complete/i,
				/continue/i,
				/yes,?\s*(?:this|it'?s)\s*(?:is|was)\s*me/i
			];
			if (ctaPatterns.some((p) => p.test(text))) score += 8;

			// Button-like styling (common in email CTA buttons)
			const style = ($el.attr('style') || '').toLowerCase();
			const className = ($el.attr('class') || '').toLowerCase();
			if (style.includes('background-color') || style.includes('background:')) score += 3;
			if (style.includes('border-radius')) score += 2;
			if (style.includes('padding')) score += 1;
			if (/btn|button|cta/i.test(className)) score += 3;

			// Image-only links are usually logos/icons, not verification CTAs
			const hasImg = $el.find('img').length > 0;
			const hasText = text.length > 0;
			if (hasImg && !hasText) score -= 5;

			// Penalize social/app store/navigation links
			if (/itunes\.apple\.com|play\.google\.com|apps\.apple\.com/i.test(href)) score -= 10;
			if (/\/comm\/feed|\/comm\/in\//i.test(href)) score -= 5;

			// Context: check if nearby text mentions verification
			const parentText = startOfText(el.parent);
			if (/verify|confirm|code|pin|security|identity/i.test(parentText)) score += 3;

			scored.push({ url: href, score });
		}

		// Sort by score descending, return URLs
		scored.sort((a, b) => b.score - a.score);
		return scored.map((s) => s.url);
	} catch {
		// Fallback to regex if Cheerio fails
		const urls: string[] = [];
		const hrefPattern = /href\s*=\s*["']([^"']+)["']/gi;
		let match;
		while ((match = hrefPattern.exec(html)) !== null) {
			if (match[1] && match[1].startsWith('http')) {
				urls.push(match[1]);
			}
		}
		return urls;
	}
}

/**
 * Check if a URL looks like a verification/auth link.
 */
function isVerificationUrl(url: string): boolean {
	const lower = url.toLowerCase();
	const keywords = [
		'verify',
		'confirm',
		'validate',
		'activate',
		'auth',
		'token',
		'magic',
		'login',
		'signin',
		'sign-in',
		'one-time',
		'otp',
		'sso',
		'callback',
		'code=',
		'nonce=',
		'hash=',
		'key=',
		'signature='
	];
	return keywords.some((kw) => lower.includes(kw));
}

/**
 * Check if a URL should be excluded (unsubscribe, images, etc.)
 */
function isExcludedUrl(url: string): boolean {
	return LINK_EXCLUDE_PATTERNS.some((pattern) => pattern.test(url));
}

/**
 * Check if a URL is well-formed (parseable, valid protocol).
 * Catches malformed URLs like "https://foo][https://bar" before they reach the scraper.
 */
function isValidUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
		// Reject URLs with embedded URL boundaries — e.g. "https://foo][https://bar"
		// which are two concatenated URLs from broken HTML parsing
		if (/\]\[|https?:\/\/.+https?:\/\//.test(url)) return false;
		return true;
	} catch {
		return false;
	}
}

/**
 * Check if the email text suggests a verification context.
 */
function isVerificationContext(text: string): boolean {
	const lower = text.toLowerCase();
	const contextKeywords = [
		'verification',
		'verify',
		'confirm',
		'one-time',
		'otp',
		'2fa',
		'two-factor',
		'security code',
		'login code',
		'sign in',
		'magic link',
		'access code',
		'authentication',
		'passcode'
	];
	return contextKeywords.some((kw) => lower.includes(kw));
}

const LINE_ENDING_TAGS: ReadonlySet<string> = new Set(['p', 'div']);

/**
 * Strip HTML tags to get plain text.
 */
function stripHtml(html: string): string {
	// One pass over the text (`html/to-text.ts`). This reads mail from anyone
	// who knows a relay address, and the chain of patterns that stood here took
	// time that grew with the square of a body made to defeat them.
	return htmlToPlainText(html, { lineEndingTags: LINE_ENDING_TAGS, tagReplacement: ' ' })
		.replace(/\s+/g, ' ')
		.trim();
}
