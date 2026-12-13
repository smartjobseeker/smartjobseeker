/**
 * The headers an inbound webhook passed on, as one shape.
 *
 * Providers send them as an object ({ "Auto-Submitted": "auto-replied" }), as
 * a list of pairs (Mailgun's `message-headers`), or as a list of
 * { name, value }; some send none. Names come out lowercased, the first value
 * of a repeated header wins, and the whole is capped: the sender wrote them.
 */

const MAX_HEADERS = 200;
const MAX_VALUE_CHARS = 2000;

export function normalizeHeaders(raw: unknown): Record<string, string> | undefined {
	let value = raw;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return undefined;
		}
	}

	const pairs: [unknown, unknown][] = [];
	if (Array.isArray(value)) {
		for (const item of value.slice(0, MAX_HEADERS)) {
			if (Array.isArray(item)) pairs.push([item[0], item[1]]);
			else if (item && typeof item === 'object') {
				const o = item as Record<string, unknown>;
				pairs.push([o.name ?? o.key, o.value]);
			}
		}
	} else if (value && typeof value === 'object') {
		pairs.push(...Object.entries(value as Record<string, unknown>).slice(0, MAX_HEADERS));
	} else {
		return undefined;
	}

	const out: Record<string, string> = {};
	for (const [name, v] of pairs) {
		if (typeof name !== 'string' || !name) continue;
		const key = name.toLowerCase().slice(0, 100);
		if (key in out) continue;
		const text = Array.isArray(v) ? v[0] : v;
		if (typeof text !== 'string' && typeof text !== 'number') continue;
		out[key] = String(text).slice(0, MAX_VALUE_CHARS);
	}
	return Object.keys(out).length > 0 ? out : undefined;
}
