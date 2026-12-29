/**
 * Which document goes out for this job: what is recorded, what the picker is
 * on, and the forms that write one into the other.
 *
 * Call it while a component sets up. The card's parts come and go with what is
 * recorded, so what the applicant picked is kept here rather than in them.
 */
import { untrack } from 'svelte';
import { exportKey, type DocType } from '#lib/utils/profile-doc-url.ts';
import { DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
import { BASE_LOCALE } from '#lib/resume-translations.ts';
import type { DocumentForJobData } from './document-for-job';

export type DocumentChoice = ReturnType<typeof documentChoice>;

export function documentChoice(
	props: () => Pick<
		DocumentForJobData,
		'app' | 'versions' | 'tailored' | 'defaultBase' | 'hasJob' | 'pdfKeys'
	>,
	/** Runs once the record is cleared. */
	onCleared: () => void
) {
	const { app, versions, tailored, defaultBase, hasJob, pdfKeys } = $derived(props());

	/**
	 * Which document type this card is about — local state, not a read of the
	 * record. Tailoring takes it as an input, so deriving it from what was
	 * recorded meant a CV could not be tailored until a CV had already been
	 * recorded, which took the version picker to do: the control this card
	 * exists to stop needing.
	 */
	let docType = $state<DocType>(untrack(() => (app.cv_type_sent === 'cv' ? 'cv' : 'resume')));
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

	let working = $state(false);
	let cvSaved = $state(false);

	/**
	 * The library picker, opened by "Change" or by the disclosure under the
	 * tailor button. Closed, the card states an answer instead of asking a
	 * question — a dropdown left on screen next to a chosen version asks it again
	 * on every visit, and nothing distinguished the version being sent from the
	 * one merely sitting in a select.
	 */
	let picking = $state(false);
	/**
	 * Which version the picker is on. Unrecorded, it opens on the version this
	 * profile actually sends rather than on nothing — the likely answer, and the
	 * only one the version-less option used to stand in for.
	 */
	function initialVersionSlug(): string {
		if (app.cv_version_sent) return app.cv_version_sent;
		return app.cv_type_sent ? '' : (defaultBase?.[docType] ?? '');
	}
	let versionSlug = $state<string>(initialVersionSlug());
	/**
	 * What is being picked: this job's own version once it has one. Without one,
	 * what the picker was put on, unless that is gone, as the tailored version is
	 * once it is deleted.
	 */
	const pickedSlug = $derived(
		tailored
			? tailored.slug
			: versionSlug && !nameOf(versionSlug)
				? initialVersionSlug()
				: versionSlug
	);
	/** Whether the picker has been touched this visit — see `describing`. */
	let touched = $state(false);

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

	/**
	 * The picker also stands in when there is nothing else to offer: no version
	 * tailored for this job, and no job to tailor one against.
	 */
	const pickerOpen = $derived(!tailored && (picking || !hasJob));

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

	/**
	 * Back to nothing recorded. The local picker has to be reset with it:
	 * `touched` is component state, so a card that had been clicked would keep
	 * describing a document against a record that no longer exists.
	 */
	function handleClear() {
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			versionSlug = initialVersionSlug();
			templateSlug = DEFAULT_TEMPLATE_ID;
			localeCode = BASE_LOCALE;
			touched = false;
			picking = false;
			onCleared();
		};
	}

	function track() {
		working = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			working = false;
		};
	}

	function handleCvSubmit() {
		saving = true;
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			await update();
			saving = false;
			if (result.type === 'success') {
				picking = false;
				cvSaved = true;
				setTimeout(() => {
					cvSaved = false;
				}, 2000);
			}
		};
	}

	/**
	 * Saving can include rendering a PDF, which takes seconds rather than
	 * milliseconds — see `pickedHasPdf`. Separate from `working` because that one
	 * gates the destructive buttons in the record row, which this must not.
	 */
	let saving = $state(false);
	/** Rendering a PDF for what is already recorded, from the repair button. */
	let makingPdf = $state(false);

	function cancelPicking() {
		docType = app.cv_type_sent === 'cv' ? 'cv' : 'resume';
		versionSlug = initialVersionSlug();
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
		get hasTailored() {
			return !!tailored;
		},
		get choseTailored() {
			return choseTailored;
		},
		get pickerBase() {
			return pickerBase;
		},
		get working() {
			return working;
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
			versionSlug = value;
		},
		get touched() {
			return touched;
		},
		set touched(value: boolean) {
			touched = value;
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
		set makingPdf(value: boolean) {
			makingPdf = value;
		},
		nameOf,
		handleClear,
		track,
		handleCvSubmit,
		cancelPicking
	};
}
