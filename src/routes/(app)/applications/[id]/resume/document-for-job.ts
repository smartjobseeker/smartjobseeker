/**
 * What the "Document for this job" card is given: the shape its parts share.
 */
import type { ComponentProps } from 'svelte';
import type PublicDocument from '#lib/components/PublicDocument/PublicDocument.svelte';
import type { LeakHit } from '#lib/resume-anonymity.ts';
import type { ItemGroup } from '#lib/tailoring.ts';
import type { ContactState } from '#lib/resume-contact-fields.ts';
import type { WordingState } from '#lib/field-variants.ts';
import type { VersionCoverage } from '#lib/version-coverage.ts';
import type { TailoringRun } from '#lib/tailoring/run.ts';
import type { DocType } from '#lib/utils/profile-doc-url.ts';

export interface DocumentForJobProps {
	app: {
		cv_type_sent: string | null;
		cv_version_sent: string | null;
		/** Template it goes out in; null is the built-in one. */
		cv_template_sent?: string | null;
		/** Language it goes out in; null is the base English. */
		cv_locale_sent?: string | null;
		/** Read without the applicant's name — see `applications.anonymous`. */
		anonymous?: boolean;
	};
	/** The applicant's own library of versions. */
	versions: { slug: string; name: string }[];
	/** This application's tailored version, if one has been generated. */
	tailored: { id: number; slug: string; name: string; baseSlug?: string | null } | null;
	/** The document going out, as its own page draws it; null when there is none. */
	document?: ComponentProps<typeof PublicDocument> | null;
	/** Whether the profile changed since a run last decided that version. */
	profileMovedOn: boolean;
	/** Everything the document being sent could print — see DocumentEditor. */
	items: ItemGroup[];
	/** Its contact details, and which of them print; empty where it is only shown. */
	contacts?: ContactState[];
	/** What it says for each field that can be worded more than one way — see JobWording. */
	wordings: WordingState[];
	coverage: Record<string, VersionCoverage>;
	/**
	 * Required skills the match credits through something related, while no
	 * skill of the applicant's carries the word itself — with the skill the
	 * match went through, when it named one, and the group the word would
	 * print in by default.
	 */
	creditedNotNamed: {
		skill: string;
		from: string | null;
		categoryId: number | null;
		/** The skill the word relates to, which it is offered a place right after. */
		anchorSkillId: number | null;
	}[];
	/**
	 * Words the tailored version carries for skills the profile holds under
	 * another name. See server/profile/skill-words.ts.
	 */
	jobWords?: {
		id: number;
		name: string;
		reason: string | null;
		categoryId: number;
		beforeSkillId: number | null;
		group: string;
	}[];
	/**
	 * Per document, how many relevant bullets sit on roles it does not print —
	 * the one thing a base still decides that varies between them. Keyed like
	 * `coverage`, and absent for a document that strands nothing. Empty once a
	 * version is tailored, when there is no base left to suggest.
	 */
	outOfReach: Record<string, number>;
	/** What this profile sends when nobody names a version, per document type. */
	defaultBase: { resume: string; cv: string } | undefined;
	profileSlug: string | undefined;
	hasJob: boolean;
	/** This profile's own presentation templates; empty for most profiles. */
	templates?: { slug: string; name: string }[];
	/** English plus every language this profile has translated into. */
	availableLocales?: { code: string; label: string; nativeLabel: string }[];
	/** Which (type, version, template, language) combinations have a PDF on disk. */
	pdfKeys?: string[];
	/** The versions whose documents print no name. */
	anonymousSlugs?: string[];
	/** What the recorded PDF still says about who they are; null when unread. */
	anonymityHits?: LeakHit[] | null;
	/** The document type being tailored right now, by a run this page may not have started. */
	tailoringNow?: DocType | null;
	/** The run this page just did, and why it failed when it did. */
	lastRun?: TailoringRun | null;
	tailoringError?: string | null;
	/** Said when the job's own spec is too thin to tailor against. */
	specWarning?: { kind: 'empty' | 'thin'; message: string } | null;
}

/** The same with the defaults filled in, which is how the card hands it to its parts. */
export type DocumentForJobData = Required<DocumentForJobProps>;
