/**
 * A posting's formal requirements, held against a profile.
 *
 * The match score never sees a posting's formal requirements: no factor asks
 * about education, so a posting that wants a university degree can score 100
 * for a profile with a vocational diploma. The requirements are read once per
 * posting (`jobs.requirements`, by the `extract_job_requirements` prompt) and
 * judged here, per profile, in code: the same answer every time, no model call
 * per match, and cheap enough to work out again whenever the profile changes
 * (`#lib/server/jobs/requirement-fit.ts`).
 *
 * A miss is one of three things. Hard: the posting requires it, leaves no way
 * round it, and the profile shows less. Soft: the profile shows less, but the
 * posting makes it a plus or accepts something else. Check: the profile cannot
 * answer it (a work permit, a driving licence), so the applicant is told to
 * check it themselves. Only a hard miss costs score, and only as a cap
 * (`capScore`): a job the applicant formally does not qualify for should not
 * read as "highly recommended", however well the rest fits.
 *
 * When in doubt this judges in the applicant's favour. A level it cannot read
 * is not a miss, an entry with no end date counts as finished, and a plain
 * "MBO" counts as the highest MBO level. A miss shown where there is none
 * teaches the applicant to ignore the block; one left out costs only what the
 * score already cost before this existed.
 *
 * Outside `#lib/server` because the job page words the misses and the server
 * judges them. See planning/JOB-REQUIREMENTS.md in the ops repo.
 */

export const REQUIREMENT_KINDS = [
	'education',
	'language',
	'certificate',
	'permit',
	'licence',
	'clearance',
	'other'
] as const;

export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

/** One formal requirement a posting states, as `jobs.requirements` stores it. */
export interface JobRequirement {
	kind: RequirementKind;
	/** The posting's own words. */
	text: string;
	/** False when the posting makes it a plus rather than a condition. */
	required: boolean;
	/**
	 * The posting accepts something other than the qualification itself: "or
	 * equivalent experience", "hbo werk- en denkniveau". A related field of
	 * study is not this: it widens the field, not the level.
	 */
	allows_equivalent: boolean;
	/** Education: EQF 1-8. Language: CEFR 1-6, A1 to C2. */
	level?: number | null;
	/** Language: ISO 639-1. */
	language?: string | null;
	/** Education: the field of study. Certificate or licence: its name. */
	field?: string | null;
}

export type MissSeverity = 'hard' | 'soft' | 'check';

/** One requirement the profile does not show it meets, as `job_matches.requirement_misses` stores it. */
export interface RequirementMiss {
	kind: RequirementKind;
	/** The posting's words. */
	text: string;
	severity: MissSeverity;
	/**
	 * What the profile shows instead, short: "MBO level 4 (EQF 4)",
	 * "conversational", "none". `missYours` makes it a sentence.
	 */
	has?: string;
}

/** What a profile offers against formal requirements (`#lib/server/profile/qualifications.ts`). */
export interface Qualifications {
	/** The highest finished education, EQF; null when no entry has a level. */
	education: { level: number; label: string } | null;
	/** The highest education still in progress, when above the finished one. */
	studying: { level: number; label: string } | null;
	/** Whether the profile lists any education at all. */
	hasEducation: boolean;
	languages: {
		code: string | null;
		name: string;
		level: number | null;
		proficiency: string | null;
	}[];
	certificates: string[];
}

/**
 * The cap per kind of hard miss. The lowest that applies wins.
 *
 * Language at 59, one below "recommend": a language the work is done in cannot
 * be learnt before an interview, and it is used every day rather than checked
 * once at the screen (decided 2026-12-19). Education at 74, one below
 * "highly recommend": a degree is often an HR screen that experience or a
 * referral gets past. Measured on the matcher golden set; see the plan.
 */
export const REQUIREMENT_CAPS: Partial<Record<RequirementKind, number>> = {
	education: 74,
	language: 59
};

/** The cap a match's misses put on its score, or null when none applies. */
export function requirementCap(
	misses: readonly RequirementMiss[] | null | undefined,
	caps: Partial<Record<RequirementKind, number>> = REQUIREMENT_CAPS
): number | null {
	let cap: number | null = null;
	for (const miss of misses ?? []) {
		if (miss.severity !== 'hard') continue;
		const kindCap = caps[miss.kind];
		if (kindCap === undefined) continue;
		cap = cap === null ? kindCap : Math.min(cap, kindCap);
	}
	return cap;
}

/** A score with the cap of its misses applied. */
export function capScore(
	score: number,
	misses: readonly RequirementMiss[] | null | undefined,
	caps?: Partial<Record<RequirementKind, number>>
): number {
	const cap = requirementCap(misses, caps);
	return cap === null ? score : Math.min(score, cap);
}

/** The CEFR level each `languages.proficiency` stands for. */
export const PROFICIENCY_CEFR: Record<string, number> = {
	basic: 2,
	conversational: 3,
	proficient: 4,
	fluent: 5,
	native: 6
};

const CEFR_NAMES = ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** "B2" for 4. */
export function cefrName(level: number): string {
	return CEFR_NAMES[level] ?? String(level);
}

/**
 * A language requirement that names no level asks for working use of it, B1
 * here: low enough that a profile listing the language at all meets it, so a
 * bare "Dutch" is a miss only for a profile without Dutch.
 */
const DEFAULT_LANGUAGE_LEVEL = 3;

/**
 * Every code a language name can be looked up by. Intl knows each language's
 * name in English and in itself, which covers "Dutch" and "Nederlands" without
 * a table to keep; the list is the languages postings here ask for.
 */
const LANGUAGE_CODES = [
	'ar',
	'bg',
	'bn',
	'ca',
	'cs',
	'da',
	'de',
	'el',
	'en',
	'es',
	'et',
	'fa',
	'fi',
	'fr',
	'ga',
	'he',
	'hi',
	'hr',
	'hu',
	'id',
	'is',
	'it',
	'ja',
	'ko',
	'lt',
	'lv',
	'ms',
	'mt',
	'nl',
	'no',
	'nb',
	'pa',
	'pl',
	'pt',
	'ro',
	'ru',
	'sk',
	'sl',
	'sq',
	'sr',
	'sv',
	'sw',
	'ta',
	'th',
	'tl',
	'tr',
	'uk',
	'ur',
	'vi',
	'zh',
	'fy',
	'lb',
	'eu',
	'gl',
	'cy'
];

let namesToCodes: Map<string, string> | null = null;

function languageNames(): Map<string, string> {
	if (namesToCodes) return namesToCodes;
	const map = new Map<string, string>(LANGUAGE_CODES.map((code) => [code, code]));
	// As each of these languages names all of them: a Dutch CV says "Engels".
	// English first, so that a name two of them share is read as English has it.
	for (const inLanguage of ['en', ...LANGUAGE_CODES]) {
		const names = new Intl.DisplayNames([inLanguage], { type: 'language' });
		// A runtime without that locale's data answers in another one.
		if (!names.resolvedOptions().locale.startsWith(inLanguage)) continue;
		for (const code of LANGUAGE_CODES) {
			const name = names.of(code)?.toLowerCase();
			if (name && !map.has(name)) map.set(name, code);
		}
	}
	// Names Intl writes differently from how people do.
	map.set('flemish', 'nl');
	map.set('vlaams', 'nl');
	map.set('norwegian', 'no');
	map.set('mandarin', 'zh');
	map.set('farsi', 'fa');
	namesToCodes = map;
	return map;
}

/** The ISO 639-1 code for a language name or code, or null when unknown. */
export function languageCode(nameOrCode: string | null | undefined): string | null {
	const key = nameOrCode?.trim().toLowerCase();
	if (!key) return null;
	const known = languageNames().get(key);
	if (known) return known === 'nb' ? 'no' : known;
	// "en-GB", "English (UK)", "Dutch, native".
	const head = key.split(/[\s(,;/-]/)[0];
	const fromHead = head ? languageNames().get(head) : undefined;
	return fromHead ? (fromHead === 'nb' ? 'no' : fromHead) : null;
}

/** The language's English name, for a sentence. */
export function languageName(code: string): string {
	try {
		return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
	} catch {
		return code;
	}
}

/**
 * The EQF level an education entry's qualification stands for, read from its
 * free-text `study_type` (and `area`, which some imports fill instead), or null
 * when it says nothing this recognises. The applicant can always set the level
 * themselves (`education.level`), which wins over this.
 *
 * Unsure readings go up, not down: a plain "MBO" is level 4, the highest MBO,
 * because a level read too low makes a miss the applicant does not have.
 */
export function eqfOfStudyType(
	studyType: string | null | undefined,
	area?: string | null
): number | null {
	const text = `${studyType ?? ''} ${area ?? ''}`.toLowerCase();
	if (!text.trim()) return null;
	const has = (re: RegExp) => re.test(text);

	if (has(/\b(ph\.? ?d|doctor(ate|al)?|promotie|doctoraat|dphil)\b/)) return 8;
	if (has(/\b(master|masters|msc|m\.sc|ma|m\.a|mba|meng|llm|mphil|drs|wo[- ]?master)\b/)) return 7;
	if (
		has(
			/\b(bachelor|bsc|b\.sc|ba|b\.a|beng|bba|llb|hbo|wo|university degree|undergraduate|licenciatura|laurea|licence|bachelor's)\b/
		)
	)
		return 6;
	if (has(/\b(associate( degree)?|ad|hnd|foundation degree|post[- ]?secondary)\b/)) return 5;
	const mbo = text.match(/\bmbo\b(?:[^0-9]{0,12}([1-4]))?/);
	if (mbo) return mbo[1] ? Number(mbo[1]) : 4;
	if (
		has(
			/\b(vwo|havo|gymnasium|atheneum|abitur|baccalaur[eé]at|a[- ]levels?|high school|secondary school|matura|ib diploma|ged)\b/
		)
	)
		return 4;
	if (has(/\b(vmbo|mavo|gcse|lower secondary)\b/)) return 2;
	if (has(/\b(primary|basisonderwijs|basisschool|elementary)\b/)) return 1;
	return null;
}

/** "MBO level 4 (EQF 4)", for the `has` of an education miss. */
function educationLabel(q: { level: number; label: string }): string {
	return q.label ? `${q.label} (EQF ${q.level})` : `EQF ${q.level}`;
}

function judgeEducation(req: JobRequirement, q: Qualifications): RequirementMiss | null {
	const wanted = req.level;
	if (!wanted) return null;
	if (!q.education) {
		// Nothing to compare with: entries without a level the code can read, or
		// no education at all. Either way the applicant knows and the app does not.
		return {
			kind: 'education',
			text: req.text,
			severity: 'check',
			has: q.hasEducation ? 'no level set' : 'none listed'
		};
	}
	if (q.education.level >= wanted) return null;
	const hard =
		req.required && !req.allows_equivalent && !(q.studying && q.studying.level >= wanted);
	return {
		kind: 'education',
		text: req.text,
		severity: hard ? 'hard' : 'soft',
		has: educationLabel(q.education)
	};
}

function judgeLanguage(req: JobRequirement, q: Qualifications): RequirementMiss | null {
	const code = languageCode(req.language);
	if (!code) return null;
	const wanted = req.level ?? DEFAULT_LANGUAGE_LEVEL;
	const held = q.languages.find((l) => (l.code ?? languageCode(l.name)) === code);
	// A language listed without a proficiency is taken as meeting the ask.
	if (held && (held.level === null || held.level >= wanted)) return null;
	return {
		kind: 'language',
		text: req.text,
		severity: req.required ? 'hard' : 'soft',
		has: held ? (held.proficiency ?? cefrName(held.level ?? 0)) : 'none'
	};
}

const CERT_NOISE = new Set([
	'certified',
	'certificate',
	'certification',
	'certifications',
	'certificaat',
	'diploma',
	'professional',
	'associate',
	'foundation',
	'and',
	'or',
	'the',
	'of',
	'een',
	'en'
]);

function certWords(text: string): Set<string> {
	return new Set(
		text
			.toLowerCase()
			.split(/[^a-z0-9+#]+/)
			.filter((w) => w.length >= 2 && !CERT_NOISE.has(w))
	);
}

function judgeCertificate(req: JobRequirement, q: Qualifications): RequirementMiss | null {
	const wanted = certWords(req.field || req.text);
	if (wanted.size === 0) return null;
	const held = q.certificates.some((name) => [...certWords(name)].some((w) => wanted.has(w)));
	if (held) return null;
	return { kind: 'certificate', text: req.text, severity: 'soft' };
}

/**
 * Every requirement the profile does not show it meets, hard misses first.
 * Permits, licences, clearances and other conditions are never judged: a
 * profile does not state them, and nationality is kept out of matching on
 * purpose. They come back as `check`.
 */
export function judgeRequirements(
	requirements: readonly JobRequirement[] | null | undefined,
	q: Qualifications
): RequirementMiss[] {
	const misses: RequirementMiss[] = [];
	for (const req of requirements ?? []) {
		let miss: RequirementMiss | null;
		switch (req.kind) {
			case 'education':
				miss = judgeEducation(req, q);
				break;
			case 'language':
				miss = judgeLanguage(req, q);
				break;
			case 'certificate':
				miss = judgeCertificate(req, q);
				break;
			default:
				miss = { kind: req.kind, text: req.text, severity: 'check' };
		}
		if (miss) misses.push(miss);
	}
	const order: Record<MissSeverity, number> = { hard: 0, soft: 1, check: 2 };
	return misses.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** What the profile shows against a miss, as a sentence for the job page. */
export function missYours(miss: RequirementMiss): string {
	switch (miss.kind) {
		case 'education':
			if (miss.has === 'no level set')
				return 'Your education has no level set, so this could not be checked.';
			if (miss.has === 'none listed') return 'Your profile lists no education.';
			return miss.has ? `Your highest: ${miss.has}.` : '';
		case 'language':
			return miss.has === 'none' || !miss.has ? 'Not among your languages.' : `Yours: ${miss.has}.`;
		case 'certificate':
			return 'Not among your certificates.';
		default:
			return '';
	}
}

/** Whether two lists of misses say the same thing, for writing only what changed. */
export function sameMisses(
	a: readonly RequirementMiss[] | null | undefined,
	b: readonly RequirementMiss[] | null | undefined
): boolean {
	const norm = (m: readonly RequirementMiss[] | null | undefined) =>
		JSON.stringify((m ?? []).map((x) => [x.kind, x.text, x.severity, x.has ?? null]));
	return norm(a) === norm(b);
}
