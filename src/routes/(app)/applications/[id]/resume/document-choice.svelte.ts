/**
 * Which document goes out for this job: what is recorded, what the picker is
 * on, and the forms that write one into the other.
 *
 * Call it while a component sets up. The card's parts come and go with what is
 * recorded, so what the applicant picked is kept here rather than in them.
 */
import { untrack } from 'svelte';
import type { ActionResult } from '$app/forms';
import { exportKey, type DocType } from '#lib/utils/profile-doc-url.ts';
import { DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
import { BASE_LOCALE } from '#lib/resume-translations.ts';
import { applyInPlace } from '../../../components/form-answer';
import type { DocumentForJobData } from './document-for-job';

export type DocumentChoice = ReturnType<typeof documentChoice>;

/** Shows by the form why it did not save. Called with '' while there is nothing to say. */
type Say = (problem: string) => void;

export function documentChoice(
	props: () => Pick<
		DocumentForJobData,
		'app' | 'versions' | 'tailored' | 'defaultBase' | 'hasJob' | 'pdfKeys' | 'tailoringNow'
	>
) {
	const { app, versions, tailored, defaultBase, hasJob, pdfKeys, tailoringNow } = $derived(props());

	/**
	 * Which document type this card is about — local state, not a read of the
	 * record. Tailoring takes it as an input, so deriving it from what was
	 * recorded meant a CV could not be tailored until a CV had already been
	 * recorded, which took the version picker to do: the control this card
	 * exists to stop needing. A run already going says which it is for.
	 */
	let docType = $state<DocType>(
		untrack(() => tailoringNow ?? (app.cv_type_sent === 'cv' ? 'cv' : 'resume'))
	);
	const docLabel = $derived(docType === 'cv' ? 'CV' : 'resume');

	/** Everything selectable here: the library, plus this job's own version. */
	const selectable = $derived(
		tailored ? [...versions, { slug: tailored.slug, name: tailored.name }] : versions
	);
	const nameOf = (slug: string) => selectable.find((v) => v.slug === slug)?.name ?? '';

	const recorded = $derived(!!app.cv_type_sent);
	/** Whether what's recorded is this job's own tailored version. */
	const choseTailored = $derived(!!tailored && app.cv_version_sent === tailored.slug);

	/**
	 * What a first toggle in the picker would build on, when no tailored version
	 * exists yet: the document currently recorded. Ignored once one does.
	 */
	const pickerBase = $derived(tailored ? (tailored.baseSlug ?? '') : (app.cv_version_sent ?? ''));

	let cvSaved = $state(false);

	/** The options. Closed, the page states an answer instead of asking a question on every visit. */
	let picking = $state(false);
	/**
	 * Where the picker opens: on what is recorded, else on this job's own
	 * version, else on the version this profile usually sends.
	 */
	const openingSlug = $derived(
		app.cv_version_sent ||
			(app.cv_type_sent ? '' : (tailored?.slug ?? defaultBase?.[docType] ?? ''))
	);
	/** What the applicant put the picker on since it opened; null before that. */
	let chosenSlug = $state<string | null>(null);
	/** Their pick, unless that version is gone, as a tailored one is once deleted. */
	const pickedSlug = $derived(
		chosenSlug === null || (chosenSlug && !nameOf(chosenSlug)) ? openingSlug : chosenSlug
	);

	/**
	 * Which template and which language the document goes out in.
	 *
	 * Recorded, not lensed. The library page carries both in the URL and lets
	 * them die with the visit, which is right for browsing a list; here they are
	 * two more facts about ONE artifact, alongside its type and its version. A
	 * Dutch employer sent the branded Dutch CV was not sent the same document as
	 * the same version in Standard English, and a record that cannot say which
	 * cannot answer "what did I send them" three weeks later.
	 *
	 * Both carry their UI form here — `'default'` and `'en'` rather than null —
	 * because that is what a `<select>` can hold. The server normalises.
	 */
	// Both start from what was sent, and the picker owns them from then on.
	let templateSlug = $state<string>(untrack(() => app.cv_template_sent || DEFAULT_TEMPLATE_ID));
	let localeCode = $state<string>(untrack(() => app.cv_locale_sent || BASE_LOCALE));

	/**
	 * Whether a PDF exists for what is recorded, and for what the picker is on.
	 *
	 * A stored export is keyed by version AND template AND language and the
	 * `.pdf` route renders nothing on demand, so this is a real question with a
	 * different answer per combination — and the difference between a link and a
	 * 404. The library answers it with an amber "Generate" button; here the save
	 * renders what it just recorded, and this is what tells the applicant it is
	 * about to, or that an earlier render never landed.
	 */
	const recordedHasPdf = $derived(
		!!app.cv_version_sent &&
			pdfKeys.includes(
				exportKey(
					app.cv_type_sent ?? 'resume',
					app.cv_version_sent,
					app.cv_template_sent,
					app.cv_locale_sent
				)
			)
	);
	const pickedHasPdf = $derived(
		!pickedSlug || pdfKeys.includes(exportKey(docType, pickedSlug, templateSlug, localeCode))
	);

	/** The picker stands in when there is no version tailored and no job to tailor one against. */
	const pickerOpen = $derived(!tailored && !hasJob);

	/**
	 * What the record currently claims, in the SAVED values rather than the
	 * picker's — the confirmations have to name what is being changed, and the
	 * picker may have been moved since without being saved.
	 */
	const recordedLabel = $derived(
		app.cv_version_sent
			? nameOf(app.cv_version_sent) || app.cv_version_sent
			: `the plain ${app.cv_type_sent === 'cv' ? 'CV' : 'resume'}`
	);

	/** Back to nothing recorded, and the picker back to where it opens. */
	function handleClear(say: Say) {
		say('');
		return async ({ result }: { result: ActionResult }) => {
			const problem = await applyInPlace(result);
			say(problem);
			if (problem) return;
			chosenSlug = null;
			templateSlug = DEFAULT_TEMPLATE_ID;
			localeCode = BASE_LOCALE;
			picking = false;
		};
	}

	function handleMakePdf(say: Say) {
		makingPdf = true;
		say('');
		return async ({ result }: { result: ActionResult }) => {
			say(await applyInPlace(result, "The PDF couldn't be made. Try again in a moment."));
			makingPdf = false;
		};
	}

	function handleCvSubmit(say: Say) {
		saving = true;
		say('');
		return async ({ result }: { result: ActionResult }) => {
			const problem = await applyInPlace(result);
			saving = false;
			say(problem);
			if (problem) return;
			picking = false;
			chosenSlug = null;
			cvSaved = true;
			setTimeout(() => {
				cvSaved = false;
			}, 2000);
		};
	}

	/**
	 * Saving can include rendering a PDF, which takes seconds rather than
	 * milliseconds — see `pickedHasPdf`.
	 */
	let saving = $state(false);
	/** Rendering a PDF for what is already recorded, from the repair button. */
	let makingPdf = $state(false);

	function cancelPicking() {
		docType = app.cv_type_sent === 'cv' ? 'cv' : 'resume';
		chosenSlug = null;
		templateSlug = app.cv_template_sent || DEFAULT_TEMPLATE_ID;
		localeCode = app.cv_locale_sent || BASE_LOCALE;
		picking = false;
	}

	return {
		get docLabel() {
			return docLabel;
		},
		get recorded() {
			return recorded;
		},
		get choseTailored() {
			return choseTailored;
		},
		get pickerBase() {
			return pickerBase;
		},
		get cvSaved() {
			return cvSaved;
		},
		get recordedHasPdf() {
			return recordedHasPdf;
		},
		get pickedHasPdf() {
			return pickedHasPdf;
		},
		get pickerOpen() {
			return pickerOpen;
		},
		get recordedLabel() {
			return recordedLabel;
		},
		get saving() {
			return saving;
		},
		get docType() {
			return docType;
		},
		set docType(value: DocType) {
			docType = value;
		},
		get picking() {
			return picking;
		},
		set picking(value: boolean) {
			picking = value;
		},
		get versionSlug() {
			return pickedSlug;
		},
		set versionSlug(value: string) {
			chosenSlug = value;
		},
		get templateSlug() {
			return templateSlug;
		},
		set templateSlug(value: string) {
			templateSlug = value;
		},
		get localeCode() {
			return localeCode;
		},
		set localeCode(value: string) {
			localeCode = value;
		},
		get makingPdf() {
			return makingPdf;
		},
		nameOf,
		handleClear,
		handleMakePdf,
		handleCvSubmit,
		cancelPicking
	};
}
