/**
 * Lightweight secret scanning + redaction for extracted document text.
 *
 * People WILL drag `.env` files and key-laden configs into uploads. We must not
 * persist their credentials verbatim (they'd end up in the AI corpus and in
 * `collected_data`). This is a best-effort gitleaks-style pass: it redacts the
 * obvious high-confidence tokens and `KEY=secret` assignments, not a guarantee.
 *
 * It runs in the app's own process on text somebody else wrote, so every
 * pattern has to take time in proportion to the text. The rule that keeps it
 * so: a pattern that reads a run of characters may only start where that run
 * starts (the `(?<![\w-])` in front). One that can start anywhere inside the
 * run reads the rest of it again from each place, and 100 KB of `eyJ-eyJ-…`
 * once held the app for seven seconds. The test times each shape.
 */

/** High-confidence token shapes → the whole match is replaced. */
const TOKEN_PATTERNS: { name: string; re: RegExp }[] = [
	{ name: 'aws-access-key', re: /\bA(?:KIA|SIA)[0-9A-Z]{16}\b/g },
	{ name: 'github-token', re: /\bgh[porsu]_[0-9A-Za-z]{36,}\b/g },
	{ name: 'github-pat', re: /\bgithub_pat_[0-9A-Za-z_]{22,}\b/g },
	{ name: 'gitlab-token', re: /(?<![\w-])glpat-[\w-]{20,}/g },
	{ name: 'npm-token', re: /\bnpm_[0-9A-Za-z]{36}\b/g },
	{ name: 'slack-token', re: /(?<![\w-])xox[baprs]-[0-9A-Za-z-]{10,}\b/g },
	{ name: 'google-api-key', re: /\bAIza[0-9A-Za-z\-_]{35}(?![\w-])/g },
	{ name: 'stripe-key', re: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}\b/g },
	{ name: 'webhook-secret', re: /\bwhsec_[0-9A-Za-z+/=]{16,}/g },
	// `sk-…` of the model providers. A digit is asked for, so a CSS class like
	// `sk-loading-spinner-container` stays.
	{ name: 'api-key', re: /(?<![\w-])sk-(?=[\w-]*\d)[\w-]{20,}/g },
	{
		name: 'jwt',
		re: /(?<![\w-])eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g
	}
];

const PRIVATE_KEY_BEGIN = /-----BEGIN (?:[A-Z0-9]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----/g;
const PRIVATE_KEY_END = /-----END (?:[A-Z0-9]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----/g;

/** `Authorization: Basic …`, as a header, in curl or in code. The scheme stays. */
const AUTH_HEADER_RE =
	/(\bauthorization["']?\s*[:=,]\s*["'`]?(?:basic|bearer|token)\s+)(?!\[REDACTED)[^\s"'`]{8,}/gi;

/** A bearer token on its own. A digit is asked for, so prose about one stays. */
const BEARER_RE = /(\bbearer\s+)(?=[\w.~+/=-]*\d)[\w.~+/=-]{20,}/gi;

/** The password in `scheme://user:password@host`. */
const URL_PASSWORD_RE = /(:\/\/[^\s:@/'"]*:)(?!\[REDACTED)[^\s/'"]+@/g;

/**
 * `SECRET = "value"` style assignments (env files, config, JSON). We keep the
 * key name (useful context) and redact only the value. The key may be quoted,
 * as JSON and Python write it. `author` is not `auth`.
 */
const ASSIGNMENT_RE =
	/(?<![\w-])((?=[\w-]*?(?:secret|token|api[_-]?key|password|passwd|pwd|private[_-]?key|access[_-]?key|auth(?!or(?!iz))))[\w-]+)(["']?\s*[:=]\s*)(['"]?)(?!\[REDACTED)([^\s'"]{8,})\3/gi;

export interface SecretScanResult {
	text: string;
	/** Number of secrets redacted. */
	count: number;
}

/**
 * Private key blocks, from BEGIN to the next END. A loop rather than one lazy
 * pattern, which would look through the rest of the text again for each BEGIN
 * that has no END.
 */
function redactPrivateKeys(text: string): SecretScanResult {
	const parts: string[] = [];
	let kept = 0;
	let count = 0;
	PRIVATE_KEY_BEGIN.lastIndex = 0;
	for (let begin; (begin = PRIVATE_KEY_BEGIN.exec(text));) {
		PRIVATE_KEY_END.lastIndex = PRIVATE_KEY_BEGIN.lastIndex;
		if (!PRIVATE_KEY_END.exec(text)) break;
		parts.push(text.slice(kept, begin.index), '[REDACTED:private-key]');
		kept = PRIVATE_KEY_BEGIN.lastIndex = PRIVATE_KEY_END.lastIndex;
		count++;
	}
	return { text: count ? parts.join('') + text.slice(kept) : text, count };
}

/**
 * Redact detected secrets from `text`. Returns the redacted text and a count.
 * Running it again over redacted text finds nothing new.
 */
export function redactSecrets(text: string): SecretScanResult {
	let { text: out, count } = redactPrivateKeys(text);

	for (const { name, re } of TOKEN_PATTERNS) {
		out = out.replace(re, () => {
			count++;
			return `[REDACTED:${name}]`;
		});
	}

	for (const re of [AUTH_HEADER_RE, BEARER_RE]) {
		out = out.replace(re, (_m, before) => {
			count++;
			return `${before}[REDACTED]`;
		});
	}
	out = out.replace(URL_PASSWORD_RE, (_m, before) => {
		count++;
		return `${before}[REDACTED]@`;
	});
	out = out.replace(ASSIGNMENT_RE, (_m, key, op, quote) => {
		count++;
		return `${key}${op}${quote}[REDACTED]${quote}`;
	});

	return { text: out, count };
}
