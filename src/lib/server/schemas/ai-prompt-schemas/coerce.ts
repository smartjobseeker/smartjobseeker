/**
 * Fields that take what a model writes for "nothing" as null.
 */
import { z } from 'zod';

/**
 * Schema for extract_job_data prompt
 * Extracts structured data from individual job posting pages
 */
// LLMs sometimes return the string "null" instead of JSON null
export const coerceNull = (v: unknown) => (v === 'null' || v === 'none' || v === 'N/A' ? null : v);

// Helper for optional nullable fields (field can be missing, null, or have a value)
export const optionalNullableString = () =>
	z.preprocess(coerceNull, z.string().optional().nullable());
export const optionalNullableNumber = () =>
	z.preprocess(
		(v) => {
			const n = coerceNull(v);
			// Coerce numeric strings like "50000" to actual numbers
			if (typeof n === 'string' && /^\d+(\.\d+)?$/.test(n.trim())) return Number(n);
			return n;
		},
		z
			.number()
			.optional()
			.nullable()
			.transform((v) => (v != null ? Math.round(v) : v))
	);
export const optionalNullableArray = () =>
	z.preprocess(coerceNull, z.array(z.string()).optional().nullable());

/**
 * ISO 4217 currency code, uppercased. Anything that isn't three letters — a
 * symbol, a name like "euros", a stray range — becomes null rather than being
 * stored as a bogus code.
 *
 * Deliberately not restricted to a fixed list: `fx_rates` carries ~30
 * currencies and a code outside it still displays correctly, it just can't be
 * converted (`convertCurrency` returns null and comparisons degrade to
 * "unknown"). That's strictly better than dropping the salary entirely, which
 * is what the old EUR/USD/GBP-only prompt did to every other currency.
 */
export const coerceCurrency = (v: unknown) => {
	const c = coerceNull(v);
	if (typeof c !== 'string') return c;
	const upper = c.trim().toUpperCase();
	return /^[A-Z]{3}$/.test(upper) ? upper : null;
};

export const optionalNullableCurrency = () =>
	z.preprocess(coerceCurrency, z.string().optional().nullable());
