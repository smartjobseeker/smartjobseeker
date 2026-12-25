/**
 * What a value of the taxonomy is.
 */
interface Alias {
	/** The original human-readable form, lowercased. E.g. "nach absprache" */
	text: string;
	/** Optional custom display label. If omitted, the canonical value's label is used.
	 *  E.g. "contractor" displays as "Contractor", not "Contract". */
	displayLabel?: string;
}

export interface Pattern {
	/** The substring, prefix, or (for mode "regex") source pattern to match */
	pattern: string;
	/**
	 * "includes" for substring match, "startsWith" for prefix match, "regex" for
	 * a full regular expression.
	 *
	 * Reach for "regex" when a short pattern would otherwise match inside a
	 * longer word — two-letter US state codes are the motivating case, where a
	 * plain `includes` of ", ne" also matches ", netherlands". Only the region
	 * classifier evaluates this mode; `buildNormalizer` skips it.
	 */
	mode: 'includes' | 'startsWith' | 'regex';
}

interface CanonicalValue {
	/** The canonical identifier, e.g. "contract", "hybrid" */
	canonical: string;
	/** The default display label, e.g. "Contract", "Hybrid" */
	label: string;
	/** Exact-match aliases (lowercased) that map to this canonical value */
	aliases: Alias[];
	/** Substring/prefix patterns for fuzzy matching (evaluated after exact match) */
	patterns?: Pattern[];
}

export interface TaxonomyCategory {
	values: CanonicalValue[];
}
