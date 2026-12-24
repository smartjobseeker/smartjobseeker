<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faCircleNotch,
		faExternalLinkAlt,
		faEye,
		faEyeSlash,
		faFileAlt,
		faFilePdf,
		faLayerGroup,
		faListCheck,
		faMagnifyingGlass,
		faPaperPlane,
		faPen,
		faPlus,
		faRotate,
		faSave,
		faWandMagicSparkles,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import type { IconDefinition } from '@fortawesome/fontawesome-common-types';
	import Card from '../../../components/Card.svelte';
	import AddSkillWord from './AddSkillWord.svelte';
	import ItemPicker from './ItemPicker.svelte';
	import TailoredActions from './TailoredActions.svelte';
	import AnonymousSwitch from './AnonymousSwitch.svelte';
	import type { LeakHit } from '#lib/resume-anonymity.ts';
	import TailoredDetails from './TailoredDetails.svelte';
	import type { Decision, LastRun } from './types';
	import type { ItemGroup } from '#lib/tailoring.ts';
	import type { WordingState } from '#lib/field-variants.ts';
	import { exportKey, profileDocUrl, type DocType } from '#lib/utils/profile-doc-url.ts';
	import {
		hiddenSkillsKey,
		recommendBase,
		type BaseChoice,
		type HiddenSkill,
		type VersionCoverage
	} from '#lib/version-coverage.ts';
	import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
	import { DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
	import { BASE_LOCALE } from '#lib/resume-translations.ts';

	/**
	 * The document going out for this job — built for it, checked, and recorded.
	 *
	 * One card, because it is one question. It was two: a version picker that
	 * also nudged you to tailor, above a panel that generated a version the
	 * picker then made you select. The loop existed because tailoring did not
	 * record itself; it does now, so what sat below is no longer an alternative
	 * to the row above but that row's provenance.
	 *
	 * Tailoring leads and the library is a disclosure under it. That ordering is
	 * the claim: a version built for this job beats one written for a class of
	 * jobs, and the library is for the other case — sending something to a job
	 * that isn't in here. It also means an applicant with no versions at all,
	 * which is every new user, no longer meets an empty dropdown as the first
	 * thing on the page.
	 *
	 * Between the record and the tailoring sit three different ways a document
	 * can fail this job — a required skill it holds back, a skill the match
	 * credits you for without the word appearing anywhere, and relevant work it
	 * leaves out. They are separate strips because they are separate failures
	 * with separate fixes; collapsing them into one "gaps" list would lose which
	 * lever applies.
	 *
	 * Three sections, one question each: what is being sent, how it holds up
	 * against this job, and what is on the version built for it. They were one
	 * card, and nothing marked where one question ended and the next began, so a
	 * switch in the last read as an edit to the document named in the first. It
	 * is that only when the record names the tailored version, which is why the
	 * first section now says so whenever it doesn't.
	 *
	 * The host page must expose `setCvSent`, `clearCvSent`, `tailorVersion`,
	 * `includeInTailored`, `discardTailored`, `keepDecision`, `rejectDecision`,
	 * `promoteTailored`, `setItemState`, `addSkillWord`, `removeSkillWord` and
	 * `generatePdfs`.
	 */
	let {
		app,
		versions,
		tailored,
		profileMovedOn,
		decisions,
		gaps,
		items,
		wordings,
		coverage,
		creditedNotNamed,
		jobWords = [],
		skillGroups = [],
		exclusions,
		outOfReach,
		heldBackParents,
		defaultBase,
		profileSlug,
		hasJob,
		templates = [],
		availableLocales = [],
		pdfKeys = [],
		anonymousSlugs = [],
		anonymityHits = null,
		lastRun = null,
		specWarning = null
	}: {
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
		/** Whether the profile changed since a run last decided that version. */
		profileMovedOn: boolean;
		decisions: Decision[];
		gaps: string[];
		/** Everything the document being sent could print — see ItemPicker. */
		items: ItemGroup[];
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
		/** Every skill group on the profile, for where a word can go. */
		skillGroups?: { id: number; name: string; skills: { id: number; name: string }[] }[];
		/** Per document, the relevant things it leaves out. Keyed like `coverage`. */
		exclusions: Record<
			string,
			Array<{ entityType: string; entityId: number; label: string; score: number }>
		>;
		/**
		 * Per document, how many relevant bullets sit on roles it does not print —
		 * the one thing a base still decides that varies between them. Keyed like
		 * `coverage`, and absent for a document that strands nothing.
		 */
		outOfReach: Record<string, number>;
		/**
		 * Per document, the roles it keeps off itself that hold work this job asks
		 * about — the part of `outOfReach` that has a name and a fix.
		 */
		heldBackParents: Record<
			string,
			Array<{
				entityType: string;
				entityId: number;
				label: string;
				count: number;
				reason: 'template' | 'profile';
			}>
		>;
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
		lastRun?: LastRun | null;
		/** Said when the job's own spec is too thin to tailor against. */
		specWarning?: { kind: 'empty' | 'thin'; message: string } | null;
	} = $props();

	const DOC_TYPES: { value: DocType; label: string }[] = [
		{ value: 'resume', label: 'Resume' },
		{ value: 'cv', label: 'CV' }
	];

	/**
	 * Which document type this card is about — local state, not a read of the
	 * record. Tailoring takes it as an input, so deriving it from what was
	 * recorded meant a CV could not be tailored until a CV had already been
	 * recorded, which took the version picker to do: the control this card
	 * exists to stop needing.
	 */
	let docType = $state<DocType>(untrack(() => (app.cv_type_sent === 'cv' ? 'cv' : 'resume')));
	let docLabel = $derived(docType === 'cv' ? 'CV' : 'resume');

	/** Everything selectable here: the library, plus this job's own version. */
	let selectable = $derived(
		tailored ? [...versions, { slug: tailored.slug, name: tailored.name }] : versions
	);
	let nameOf = (slug: string) => selectable.find((v) => v.slug === slug)?.name ?? '';

	let recorded = $derived(!!app.cv_type_sent);
	/** Whether what's recorded is this job's own tailored version. */
	let choseTailored = $derived(!!tailored && app.cv_version_sent === tailored.slug);

	/**
	 * What a first toggle in the picker would build on, when no tailored version
	 * exists yet: the document currently recorded. Ignored once one does.
	 */
	let pickerBase = $derived(tailored ? (tailored.baseSlug ?? '') : (app.cv_version_sent ?? ''));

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
	/** Nothing to ask a profile with one template and one language — most of them. */
	let offersTemplate = $derived(templates.length > 0);
	let offersLocale = $derived(availableLocales.length > 1);
	let offersPresentation = $derived(offersTemplate || offersLocale);

	/** What the record says it went out as, named — blank for the defaults. */
	let sentTemplateName = $derived(
		app.cv_template_sent
			? (templates.find((t) => t.slug === app.cv_template_sent)?.name ?? app.cv_template_sent)
			: ''
	);
	let sentLocaleName = $derived(
		app.cv_locale_sent
			? (availableLocales.find((l) => l.code === app.cv_locale_sent)?.nativeLabel ??
					app.cv_locale_sent)
			: ''
	);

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
	let recordedHasPdf = $derived(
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
	let pickedHasPdf = $derived(
		!versionSlug || pdfKeys.includes(exportKey(docType, versionSlug, templateSlug, localeCode))
	);

	/**
	 * The picker stands in for the tailor button whenever tailoring isn't the
	 * offer: no job to tailor against, or a tailored version already made (whose
	 * own section below carries the regenerate).
	 */
	let pickerOpen = $derived(picking || !hasJob || !!tailored);

	/**
	 * The document the warnings below describe: whatever is being eyed in the
	 * picker while it is open, else whatever is recorded.
	 *
	 * Before either exists they stay quiet. The picker defaults to no version
	 * whether or not anything was ever recorded, so without this the strips
	 * answer for the plain base document and phrase it as the document being
	 * sent — telling an applicant who hasn't chosen anything what "the resume
	 * you're sending" omits.
	 */
	let activeSlug = $derived(picking ? versionSlug : (app.cv_version_sent ?? ''));
	let describing = $derived(recorded || (picking && touched));
	/** Whether the document the warnings describe is this job's tailored version. */
	let activeIsTailored = $derived(!!tailored && activeSlug === tailored.slug);
	/**
	 * A tailored version about to be sent as the other type. It is one selection,
	 * made for the type it was tailored as: a CV's was never cut to a page, and
	 * a resume's was. Sending it as the other one is allowed, and regenerating
	 * (which posts the type picked here) is what makes it that document.
	 */
	let tailoredAsOther = $derived(
		!!tailored &&
			versionSlug === tailored.slug &&
			app.cv_version_sent === tailored.slug &&
			!!app.cv_type_sent &&
			app.cv_type_sent !== docType
	);

	/**
	 * Which of the applicant's versions to build on — stated, not asked, and no
	 * longer the thing that decides what goes on the page.
	 *
	 * It used to be. Measured across seven of this profile's versions on one job,
	 * the finished document ran from 33 items to 37 depending only on where it
	 * started. Every eligible item competes now, so six of those seven produce
	 * the same document and the seventh differs only where the applicant marked
	 * two items as alternatives — which is the base's remaining job, along with
	 * the running order, the roles that are in reach at all, and being the
	 * version the diff is a diff against.
	 */
	let chosenBase = $state<string | null>(null);

	/**
	 * The plain document is not a candidate here, though it is one for "which
	 * version should I send".
	 *
	 * An item assigned to a version is hidden from the version-less document, so
	 * building on that document is not starting from the widest pool — it is
	 * starting from one that specifically excludes everything the applicant
	 * curated. It cost four side projects the first time it happened, and the
	 * version it produces carries an amber warning saying so. A version is the
	 * right answer whenever there is one; which version is what the ranking and
	 * these fallbacks decide, and every branch says why on screen.
	 *
	 * The ranking used to be skill coverage, which is now the wrong question:
	 * a required skill the applicant has is pinned onto whatever this starts
	 * from, so the base's coverage says nothing about the finished document.
	 * What it still decides is which roles and skill groups are reachable —
	 * see recommendBase. When nothing separates the versions on that, which is
	 * the common case, no version is announced as the closest and the applicant's
	 * own default answers instead.
	 */
	function pickBase(dt: DocType): { slug: string; why: string } {
		const winner = recommendBase(
			dt,
			versions.map((v) => v.slug),
			{ outOfReach, coverage }
		);
		if (winner) return { slug: winner.versionSlug, why: reachWhy(winner) };

		// The rest say nothing. Building on the version you send is what anyone
		// would expect, and a line explaining it is a line the applicant has to
		// read past on every visit to get to the button.
		const fallback = defaultBase?.[dt] ?? '';
		if (fallback && versions.some((v) => v.slug === fallback)) return { slug: fallback, why: '' };
		if (versions.length > 0) return { slug: versions[0].slug, why: '' };
		return { slug: '', why: '' };
	}

	/**
	 * Why this one — in terms of what a base is actually for.
	 *
	 * Never "it names 3 of the 5 skills this job asks for" any more. That was
	 * true of the version and irrelevant to the document, and it sat in the same
	 * sentence as "what goes on the page is picked from everything on your
	 * profile", contradicting it.
	 */
	function reachWhy(choice: BaseChoice): string {
		if (choice.decidedBy === 'skills') {
			return "the version that keeps the most of this job's required skills in reach";
		}
		const n = choice.outOfReach;
		if (n === 0) return "the version that leaves none of this job's evidence out of reach";
		return `the version that leaves the least out of reach — ${n} relevant ${n === 1 ? 'bullet' : 'bullets'} still sit on roles it doesn't print`;
	}

	/**
	 * What choosing this base costs, appended to its name in the base picker —
	 * the same number the suggestion ranks on, so the choice and its reason are
	 * the same fact rather than two.
	 */
	function reachLabel(slug: string): string {
		const n = outOfReach[hiddenSkillsKey(docType, slug)] ?? 0;
		return n > 0 ? ` — ${n} relevant ${n === 1 ? 'bullet' : 'bullets'} out of reach` : '';
	}

	let baseChoice = $derived(pickBase(docType));
	let baseSlug = $derived(chosenBase ?? baseChoice.slug);
	let baseName = $derived(nameOf(baseSlug));
	/** The reason only stands while the suggestion does. */
	let baseWhy = $derived(chosenBase === null ? baseChoice.why : '');
	let showBasePicker = $state(false);

	/**
	 * Skills this job requires that the applicant has but the document they're
	 * about to send wouldn't print — profile-only ones, mostly. Precomputed by
	 * the server for every template x version pair, so flipping either control
	 * answers instantly and without a round trip.
	 *
	 * Counted by exact name, which is deliberately stricter than the match score
	 * beside it: the matcher counts "SQL" through MySQL and PostgreSQL, but a
	 * document that prints those does not print the word SQL, and a keyword
	 * search for it will not find one.
	 */
	let hiddenSkills = $derived(
		describing ? (coverage[hiddenSkillsKey(docType, activeSlug)]?.hidden ?? []) : []
	);
	/** Relevant things the chosen document leaves out. Gated for the same reason. */
	let hiddenEvidence = $derived(
		describing ? (exclusions[hiddenSkillsKey(docType, activeSlug)] ?? []) : []
	);
	/**
	 * Roles this document keeps off itself that hold work this job asks about.
	 *
	 * The one omission nothing on this page could report before. A bullet on a
	 * role the document doesn't print was dropped from the evidence warning on
	 * purpose — its "Put it back" button wrote an override that changed nothing,
	 * because the filter meets the role first — so the fix was to stop listing
	 * them. Which left an applicant with four relevant bullets behind two
	 * roles tagged "CV only" and no way to find that out.
	 *
	 * Reported rather than done: a run may bring back a role whose only reason
	 * for hiding is a version tag, but not one held off this document on
	 * purpose. Which jobs you list is the shape of a history, and that is the
	 * applicant's sentence to write.
	 */
	let heldBackRoles = $derived(
		describing ? (heldBackParents[hiddenSkillsKey(docType, activeSlug)] ?? []) : []
	);
	let heldBackItems = $derived(heldBackRoles.reduce((sum, role) => sum + role.count, 0));

	/** Hidden skills whose name the document already prints inside another. */
	let carried = $derived(hiddenSkills.filter((s) => s.carriedBy));

	/**
	 * The credited words, each with where it stands: on this job's version as a
	 * word of its own, printed inside a longer skill name on the document
	 * described, or nowhere at all.
	 *
	 * A carried one stays offered, as a hidden skill carried by another does in
	 * the strip below: a keyword search finds "API" in "API design", a person
	 * skimming the list may not, and which reader matters is the applicant's
	 * call. What changes is the claim. "A keyword search finds nothing" was said
	 * of words sitting on the page inside others.
	 */
	let credited = $derived(
		creditedNotNamed.map((c) => {
			const key = c.skill.trim().toLowerCase();
			return {
				...c,
				word: jobWords.find((w) => w.name.trim().toLowerCase() === key) ?? null,
				carriedBy: describing
					? (coverage[hiddenSkillsKey(docType, activeSlug)]?.carried?.[key] ?? null)
					: null
			};
		})
	);
	let creditedOpen = $derived(credited.filter((c) => !c.word));
	let creditedAdded = $derived(credited.filter((c) => !!c.word));
	let creditedCarried = $derived(creditedOpen.filter((c) => !!c.carriedBy));

	/**
	 * Where a credited word can go: the skill groups the document it is added to
	 * prints, which is the one the panel below describes, each with the skills it
	 * prints, for the position. Every group on the profile when the panel has
	 * nothing to say, which is before anything is recorded.
	 */
	let wordGroups = $derived.by(() => {
		const printing = items
			.filter((g) => g.section === 'skills' && g.on && g.entityId !== null)
			.map((g) => ({
				id: g.entityId as number,
				name: g.title,
				skills: g.rows
					.filter((r) => r.entityType === OVERRIDE_ENTITIES.skill && r.on)
					.map((r) => ({ id: r.entityId, name: r.label }))
			}));
		return printing.length > 0 ? printing : skillGroups;
	});

	/** Everything the checks raise, across all four. */
	let checkCount = $derived(
		hiddenEvidence.length + hiddenSkills.length + creditedOpen.length + heldBackRoles.length
	);

	/**
	 * Whether "no version" names something sendable.
	 *
	 * For most profiles it does not. `/p/[slug]/resume` with no version renders
	 * the profile's PUBLIC version, PDF export is keyed by slug, and the card
	 * links nothing for it — so on a profile with a public version set, "your
	 * plain resume" is a label for a document that cannot be sent, sitting at the
	 * top of the list of ones that can.
	 *
	 * It stays offered where it is real: a profile with no public version for
	 * this document type. And it stays offered to anyone who already recorded it,
	 * because a picker that cannot show what the record says would rewrite that
	 * record on the next save.
	 */
	let plainIsSendable = $derived(!(defaultBase?.[docType] ?? ''));
	let plainWasRecorded = $derived(recorded && !app.cv_version_sent && app.cv_type_sent === docType);
	let offerPlain = $derived(plainIsSendable || plainWasRecorded);

	let liftTarget = $derived(activeSlug ? nameOf(activeSlug) || activeSlug : 'all your documents');

	/**
	 * How much of what this job asks for a candidate would actually print,
	 * appended to its name in the picker.
	 *
	 * The measurement used to headline this card as a suggestion to send one
	 * version over another. It reads better as an annotation on the choice than
	 * as a recommendation competing with the tailor button — same number, no
	 * second opinion about what to do with it.
	 */
	function covLabel(slug: string): string {
		const entry = coverage[hiddenSkillsKey(docType, slug)];
		// Nothing to say for a profile that names none of the job's skills
		// anywhere: every version would read "names 0".
		if (!entry || entry.required === 0 || entry.owned + entry.shown.length === 0) return '';
		return ` — names ${entry.shown.length} of ${entry.required}`;
	}

	/**
	 * What the record currently claims, in the SAVED values rather than the
	 * picker's — the confirmations have to name what is being changed, and the
	 * picker may have been moved since without being saved.
	 */
	let recordedLabel = $derived(
		app.cv_version_sent
			? nameOf(app.cv_version_sent) || app.cv_version_sent
			: `the plain ${app.cv_type_sent === 'cv' ? 'CV' : 'resume'}`
	);

	/**
	 * Where to look at a candidate document before committing to it.
	 *
	 * Null for the version-less selection on purpose: `profileDocUrl` with no
	 * version produces a URL with no `?version=`, which the public route
	 * resolves to the profile's PUBLIC version — so a "preview" there would show
	 * a different document than the one being considered, which is worse than
	 * offering nothing.
	 */
	function previewUrl(slug: string): string | null {
		if (!profileSlug || !slug) return null;
		return profileDocUrl({
			profileSlug,
			docType,
			versionSlug: slug,
			template: templateSlug,
			locale: localeCode
		});
	}

	let lifting = $state<number | null>(null);
	let lifted = $state<number[]>([]);
	let liftError = $state<string | null>(null);

	async function lift(skill: HiddenSkill) {
		if (lifting !== null) return;
		lifting = skill.id;
		liftError = null;
		try {
			const res = await fetch('/api/profile-skills', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: skill.id, show_on: activeSlug || 'all' })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body?.error || "Couldn't update the skill.");
			lifted = [...lifted, skill.id];
			// Recompute the strip against the new tags.
			await refreshAll();
		} catch (e) {
			liftError = e instanceof Error ? e.message : "Couldn't update the skill.";
		} finally {
			lifting = null;
		}
	}

	/**
	 * Clearing is a small destructive act on a factual record — what you told
	 * this application you sent — and the two other places on this page that
	 * throw something away (a note, a tailored version) both ask twice.
	 */
	let confirmingClear = $state(false);

	/**
	 * Back to nothing recorded. The local picker has to be reset with it:
	 * `touched` is component state, so a card that had been clicked would keep
	 * describing a document against a record that no longer exists.
	 */
	function handleClear() {
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			versionSlug = '';
			templateSlug = DEFAULT_TEMPLATE_ID;
			localeCode = BASE_LOCALE;
			touched = false;
			picking = false;
			lifted = [];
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
	/**
	 * Named for what the click does, which is not the same thing twice: with no
	 * file it makes the first one, with a file it replaces it. Said in the label
	 * because the button looks identical either way and the difference is whether
	 * something already on disk is about to be overwritten.
	 */
	let pdfButtonLabel = $derived(
		makingPdf
			? recordedHasPdf
				? 'Regenerating…'
				: 'Making the PDF…'
			: recordedHasPdf
				? 'Regenerate the PDF'
				: 'Make the PDF'
	);

	/** The document the checks describe, by name: the picker's while it is open. */
	let checkedLabel = $derived(
		picking
			? versionSlug
				? nameOf(versionSlug) || versionSlug
				: `your plain ${docLabel}`
			: recordedLabel
	);

	/**
	 * Which view of the contents is showing. Everything by default, because that
	 * is where the switches are; a run that has just finished opens on what it
	 * changed, which is the part worth reading right then.
	 */
	let contentsView = $state<'everything' | 'changes'>('everything');
	$effect(() => {
		if (lastRun) contentsView = 'changes';
	});
	let itemTotal = $derived(items.reduce((n, group) => n + group.rows.length, 0));
	/** Counted against what actually prints: a row inside a hidden role does not. */
	let itemsShowing = $derived(
		items.reduce((n, group) => n + (group.on ? group.rows.filter((r) => r.on).length : 0), 0)
	);
	/**
	 * Decisions that change the document (see Decision.keptAsBase), and the
	 * words it carries of its own.
	 */
	let changeCount = $derived(decisions.filter((d) => !d.keptAsBase).length + jobWords.length);
	let tailoredBaseName = $derived(tailored?.baseSlug ? nameOf(tailored.baseSlug) : '');
	let tailoredHasPdf = $derived(
		!!tailored &&
			pdfKeys.includes(exportKey(docType, tailored.slug, app.cv_template_sent, app.cv_locale_sent))
	);

	function cancelPicking() {
		versionSlug = app.cv_version_sent || '';
		docType = app.cv_type_sent === 'cv' ? 'cv' : 'resume';
		templateSlug = app.cv_template_sent || DEFAULT_TEMPLATE_ID;
		localeCode = app.cv_locale_sent || BASE_LOCALE;
		picking = false;
	}
</script>

<!--
	Template and language, wherever the document is being decided.

	Rendered inside whichever form is asking — the tailor run or the library
	picker — so the same click that records a version records what it looks like
	and what language it is in. Three selects and one Save, not a lens above a
	list: the library page's switchers browse a list of documents, this one
	describes the single document going to this job.

	Absent for a profile with no templates of its own and no translations, which
	is most of them; the server then records the built-in template and English
	without ever being asked.
-->
{#snippet presentationControls()}
	{#if offersPresentation}
		<div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
			{#if offersTemplate}
				<label class="flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)]">
					Template
					<select
						name="template"
						bind:value={templateSlug}
						class="rounded-md border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					>
						<option value={DEFAULT_TEMPLATE_ID}>Standard</option>
						{#each templates as t (t.slug)}
							<option value={t.slug}>{t.name}</option>
						{/each}
					</select>
				</label>
			{/if}
			{#if offersLocale}
				<label class="flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)]">
					Language
					<select
						name="locale"
						bind:value={localeCode}
						class="rounded-md border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					>
						{#each availableLocales as l (l.code)}
							<option value={l.code}>{l.nativeLabel}</option>
						{/each}
					</select>
				</label>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet sectionHeading(icon: IconDefinition, title: string, detail = '')}
	<div class="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
		<h3 class="flex items-center gap-2 text-sm font-semibold text-[var(--dash-text)]">
			<FontAwesomeIcon {icon} class="h-3.5 w-3.5 text-[var(--dash-primary)]" />
			{title}
		</h3>
		{#if detail}
			<span class="text-xs text-[var(--dash-text-secondary)]">{detail}</span>
		{/if}
	</div>
{/snippet}

<div>
	<div class="mb-3 flex items-center gap-2">
		<FontAwesomeIcon icon={faFileAlt} class="h-5 w-5 text-[var(--dash-primary)]" />
		<h2 class="text-lg font-semibold text-[var(--dash-text)]">Document for this job</h2>
	</div>

	<div class="space-y-4">
		<Card padding="lg">
			{@render sectionHeading(faPaperPlane, 'Sending')}
			{#if recorded && !picking}
				<!-- The answer, not the question. Open and PDF live here rather than in a
			     footer below the checks: they act on this document, and putting them
			     beside its name is what makes the row read as a record. -->
				<div
					class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3"
				>
					<div class="min-w-0">
						<p class="truncate text-sm font-medium text-[var(--dash-text)]">
							{recordedLabel}<span class="font-normal text-[var(--dash-text-secondary)]">
								· {app.cv_type_sent === 'cv' ? 'CV' : 'Resume'}{sentTemplateName
									? ` · ${sentTemplateName}`
									: ''}{sentLocaleName ? ` · ${sentLocaleName}` : ''}{choseTailored
									? ' · tailored for this job'
									: ''}
							</span>
						</p>
					</div>
					<div class="flex flex-wrap items-center gap-3">
						{#if app.cv_version_sent && app.cv_type_sent && profileSlug}
							{@const dt = app.cv_type_sent as DocType}
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							<a
								href={profileDocUrl({
									profileSlug,
									docType: dt,
									versionSlug: app.cv_version_sent,
									template: app.cv_template_sent,
									locale: app.cv_locale_sent
								})}
								target="_blank"
								rel="noopener"
								class="dash-link-ext"
							>
								<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3" />
								Open
							</a>
							{#if recordedHasPdf}
								<a
									href={profileDocUrl({
										profileSlug,
										docType: dt,
										versionSlug: app.cv_version_sent,
										pdf: true,
										template: app.cv_template_sent,
										locale: app.cv_locale_sent
									})}
									target="_blank"
									rel="noopener"
									class="dash-link-ext"
								>
									<FontAwesomeIcon icon={faFilePdf} class="h-3 w-3" />
									PDF
								</a>
							{/if}
							<!-- Offered whether or not a file already exists, because the two
						     cases the applicant reaches for it in are the same act. With no
						     stored export the PDF link would 404 and this is the way to one;
						     with a stale one — a template edited, a translation corrected,
						     bullets refitted — it is the way to a current one. Nothing else
						     on this page re-renders in place: every other refresh rides an
						     edit to the tailored version, the library's own Regenerate button
						     never lists `app-<id>` versions, and re-saving the same
						     template and language is a no-op by design. Hiding it once a file
						     existed left no way at all. -->
							<form
								method="POST"
								action="?/generatePdfs"
								use:enhance={() => {
									makingPdf = true;
									return async ({ update }) => {
										await update();
										makingPdf = false;
									};
								}}
							>
								<button
									type="submit"
									disabled={makingPdf}
									class="dash-link-ext disabled:opacity-70 {recordedHasPdf
										? 'border border-[var(--dash-border)] !bg-[var(--dash-bg)] !text-[var(--dash-text-secondary)] hover:!bg-[var(--dash-primary)]/10 hover:!text-[var(--dash-primary)]'
										: '!bg-amber-500/10 !text-amber-600 hover:!bg-amber-500/20'}"
								>
									<FontAwesomeIcon
										icon={makingPdf ? faCircleNotch : recordedHasPdf ? faRotate : faFilePdf}
										spin={makingPdf}
										class="h-3 w-3"
									/>
									{pdfButtonLabel}
								</button>
							</form>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/if}
						<button
							type="button"
							onclick={() => {
								picking = true;
								touched = false;
							}}
							class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)]"
						>
							<FontAwesomeIcon icon={faPen} class="h-3 w-3" />
							Change
						</button>
					</div>
				</div>
				{#if cvSaved}
					<p class="mt-2 flex items-center gap-1.5 text-[10px] text-[var(--dash-success)]">
						<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
						Saved
					</p>
				{/if}
			{:else}
				<!-- Nothing chosen yet, or the applicant asked to change it. The document
			     type governs everything below: what gets tailored, what the warnings
			     answer about, and what the links open. -->
				<div class="mb-4 inline-flex overflow-hidden rounded-lg border border-[var(--dash-border)]">
					{#each DOC_TYPES as opt, i (opt.value)}
						<button
							type="button"
							onclick={() => {
								docType = opt.value;
								touched = true;
							}}
							class="px-3 py-1.5 text-sm transition-colors {docType === opt.value
								? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
								: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'} {i > 0
								? 'border-l border-[var(--dash-border)]'
								: ''}"
						>
							{opt.label}
						</button>
					{/each}
				</div>

				{#if !pickerOpen}
					<!-- The offer. One button, and the base stated under it rather than
				     asked in front of it. -->
					<form method="POST" action="?/tailorVersion" use:enhance={track}>
						<input type="hidden" name="doc_type" value={docType} />
						<input type="hidden" name="base_slug" value={baseSlug} />
						<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
							Build a {docLabel} for this job: it picks what to <em>show</em> from everything on your
							profile — which achievements, which side projects, and any skill this job requires that
							your document would otherwise hide. It never rewrites your words.
						</p>
						{#if specWarning}
							<!-- Before the button, not after the result: every pass below keys off
						     the job's required skills, and with none it quietly does less and
						     hands back a document that looks exactly like a good one. -->
							<p
								class="mb-3 rounded-lg border border-[var(--dash-warning-border,var(--dash-border))] bg-[var(--dash-warning-bg,var(--dash-bg-hover))] px-3 py-2 text-xs text-[var(--dash-text-secondary)]"
							>
								{specWarning.message}
							</p>
						{/if}
						{@render presentationControls()}
						<button
							type="submit"
							disabled={working}
							class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-70"
						>
							{#if working}
								<FontAwesomeIcon icon={faCircleNotch} spin class="h-3.5 w-3.5" />
								Working…
							{:else}
								<FontAwesomeIcon icon={faWandMagicSparkles} class="h-3.5 w-3.5" />
								Tailor a {docLabel} for this job
							{/if}
						</button>
						<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
							<!-- A fact and a link, not an explanation. Basing on the version you
						     already send is the obvious thing to do, and saying why the
						     obvious thing was done is noise in front of a button — the
						     sentence that lived here explained the base at length and was
						     read as "this decides the contents" twice by the person who
						     built it. `baseWhy` is set only when the ranking overrode that
						     default, which is the one time the choice is worth a word. -->
							Based on
							<strong class="font-medium">
								{baseName || `your plain ${docLabel}`}
							</strong>{#if baseWhy}
								— {baseWhy}{/if}.
							{#if versions.length > 0}
								<button
									type="button"
									onclick={() => (showBasePicker = !showBasePicker)}
									class="text-[var(--dash-primary)] hover:underline"
								>
									{showBasePicker ? 'Never mind' : 'Change'}
								</button>
							{/if}
						</p>
						{#if showBasePicker}
							<!-- A real choice, not a formality. A run can reach a bullet, a
						     held-back skill, and a role hidden only by a version tag — but
						     never a skill group it leaves out, nor a role kept off this
						     document on purpose. That is what the count beside each option
						     is: what this base puts past reach. -->
							<select
								value={baseSlug}
								onchange={(e) => (chosenBase = e.currentTarget.value)}
								aria-label="Version to start from"
								class="mt-2 rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-xs focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							>
								<option value="">Your plain {docLabel}{reachLabel('')}</option>
								{#each versions as v (v.slug)}
									<option value={v.slug}>{v.name}{reachLabel(v.slug)}</option>
								{/each}
							</select>
						{/if}
					</form>

					<!-- The other case, kept quiet: a job that isn't really in here, or one
				     that doesn't need its own document. -->
					<div class="mt-4 border-t border-[var(--dash-border)] pt-3">
						<button
							type="button"
							onclick={() => (picking = true)}
							class="text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
						>
							Or send one of my versions as it is →
						</button>
					</div>
				{:else}
					{#if !hasJob}
						<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
							Link a job to this application to tailor a {docLabel} for it. Until then, record which of
							your versions you're sending.
						</p>
					{/if}
					<form method="POST" action="?/setCvSent" use:enhance={handleCvSubmit}>
						<input type="hidden" name="cv_type_sent" value={docType} />
						{@render presentationControls()}
						<div class="flex flex-col gap-2 sm:flex-row">
							<select
								name="version_slug"
								bind:value={versionSlug}
								onchange={() => (touched = true)}
								aria-label="Version to send"
								class="flex-1 rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							>
								{#if offerPlain}
									<option value="">Your plain {docLabel} (no version){covLabel('')}</option>
								{/if}
								{#each versions as v (v.slug)}
									<option value={v.slug}>{v.name}{covLabel(v.slug)}</option>
								{/each}
								{#if tailored}
									<option value={tailored.slug}>
										{tailored.name} — tailored for this job{covLabel(tailored.slug)}
									</option>
								{/if}
							</select>
							<!-- The label says when the save is also a render. Exports are
						     keyed by version, template and language together, so a
						     combination nobody has exported yet has no PDF — and the save
						     makes one rather than leaving a dead link behind. It takes
						     seconds, which is worth a word in front of the click. -->
							<button
								type="submit"
								disabled={saving}
								class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-70"
							>
								<FontAwesomeIcon
									icon={saving ? faCircleNotch : faSave}
									spin={saving}
									class="h-3.5 w-3.5"
								/>
								{#if saving}
									{pickedHasPdf ? 'Saving…' : 'Making the PDF…'}
								{:else}
									{recorded ? 'Save' : 'Set'}{pickedHasPdf ? '' : ' & make the PDF'}
								{/if}
							</button>
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							{#if previewUrl(versionSlug)}
								<a
									href={previewUrl(versionSlug)}
									target="_blank"
									rel="noopener"
									class="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)]"
								>
									<FontAwesomeIcon icon={faEye} class="h-3.5 w-3.5" />
									Preview
								</a>
							{/if}
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{#if recorded || picking}
								<button
									type="button"
									onclick={cancelPicking}
									class="flex items-center justify-center rounded-lg px-3 py-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
								>
									Cancel
								</button>
							{/if}
						</div>
						{#if tailoredAsOther}
							<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
								{docType === 'resume'
									? 'This was tailored as a CV, which has no page limit. Regenerate it below to fit it to a resume’s length.'
									: 'This was tailored as a resume, so lines were left out to fit the page. Regenerate it below to get them back on the CV.'}
							</p>
						{/if}
					</form>
				{/if}
			{/if}

			{#if tailored && !choseTailored && !picking}
				<!-- The version built for this job, when the record names something
			     else. The contents section edits THAT version whatever the record
			     says, and without a word here a switch there reads as an edit to the
			     document named above. It did, to the person who built it. -->
				<div
					class="mt-3 rounded-lg border border-[var(--dash-primary)]/30 bg-[var(--dash-primary)]/5 p-3"
				>
					<p class="text-xs text-[var(--dash-text)]">
						{#if recorded}
							You also have a {docLabel} tailored for this job,
							<strong class="font-medium">{tailored.name}</strong>, but you're sending {recordedLabel}.
							“What's on it” below edits the tailored one.
						{:else}
							You have a {docLabel} tailored for this job:
							<strong class="font-medium">{tailored.name}</strong>.
						{/if}
					</p>
					<div class="mt-2 flex flex-wrap items-center gap-3">
						<form method="POST" action="?/setCvSent" use:enhance={handleCvSubmit}>
							<input type="hidden" name="cv_type_sent" value={docType} />
							<input type="hidden" name="version_slug" value={tailored.slug} />
							<!-- `setCvSent` writes the template and language from what it is
						     given, so a form naming only the version would change the
						     version AND silently reset the presentation. -->
							<input type="hidden" name="template" value={app.cv_template_sent ?? ''} />
							<input type="hidden" name="locale" value={app.cv_locale_sent ?? ''} />
							<button
								type="submit"
								disabled={saving}
								class="inline-flex items-center gap-1.5 rounded border border-[var(--dash-primary)]/40 bg-[var(--dash-card)] px-2 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary)]/10 disabled:opacity-70"
							>
								<FontAwesomeIcon
									icon={saving ? faCircleNotch : faCheck}
									spin={saving}
									class="h-2.5 w-2.5"
								/>
								{recorded ? 'Send this one instead' : 'Send this one'}
							</button>
						</form>
						{#if profileSlug}
							<!-- eslint-disable svelte/no-navigation-without-resolve -->
							<a
								href={profileDocUrl({
									profileSlug,
									docType,
									versionSlug: tailored.slug,
									template: app.cv_template_sent,
									locale: app.cv_locale_sent
								})}
								target="_blank"
								rel="noopener"
								class="dash-link-ext"
							>
								<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3" />
								Open
							</a>
							{#if tailoredHasPdf}
								<a
									href={profileDocUrl({
										profileSlug,
										docType,
										versionSlug: tailored.slug,
										pdf: true,
										template: app.cv_template_sent,
										locale: app.cv_locale_sent
									})}
									target="_blank"
									rel="noopener"
									class="dash-link-ext"
								>
									<FontAwesomeIcon icon={faFilePdf} class="h-3 w-3" />
									PDF
								</a>
							{/if}
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/if}
					</div>
				</div>
			{/if}

			{#if recorded}
				<div class="mt-4">
					{#if confirmingClear}
						<div class="inline-flex flex-wrap items-center gap-2">
							<span class="text-[10px] text-[var(--dash-text-secondary)]">
								Forget that you're sending {recordedLabel}?
							</span>
							<form
								method="POST"
								action="?/clearCvSent"
								use:enhance={() => {
									const done = handleClear();
									confirmingClear = false;
									return done;
								}}
							>
								<button type="submit" class="text-[10px] text-[var(--dash-error)] hover:underline">
									Clear
								</button>
							</form>
							<button
								type="button"
								onclick={() => (confirmingClear = false)}
								class="text-[10px] text-[var(--dash-text-secondary)] hover:underline"
							>
								Cancel
							</button>
						</div>
					{:else}
						<button
							type="button"
							onclick={() => (confirmingClear = true)}
							title="Forget what was recorded here"
							class="inline-flex items-center gap-1.5 text-[10px] text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-error)]"
						>
							<FontAwesomeIcon icon={faXmark} class="h-2.5 w-2.5" />
							Clear this record
						</button>
					{/if}
				</div>
			{/if}
			<!-- Beside what is being sent, because it is a fact about who reads it:
			     the employer's procedure, true whichever document goes. -->
			<div class="mt-4 border-t border-[var(--dash-border)] pt-3">
				<AnonymousSwitch
					anonymous={!!app.anonymous}
					sending={recorded
						? {
								label: recordedLabel,
								anonymous: !!app.cv_version_sent && anonymousSlugs.includes(app.cv_version_sent),
								fromLibrary: !!app.cv_version_sent && !choseTailored
							}
						: null}
					hits={anonymityHits}
				/>
			</div>
		</Card>

		{#if hasJob}
			<Card padding="lg">
				{@render sectionHeading(
					faListCheck,
					'Check against the job',
					describing ? `for ${checkedLabel}` : ''
				)}
				{#if !describing && creditedNotNamed.length === 0}
					<p class="text-xs text-[var(--dash-text-secondary)]">
						Once you choose what you're sending, it's checked against this job here.
					</p>
				{:else if checkCount === 0 && lifted.length === 0 && creditedAdded.length === 0}
					<p class="text-xs text-[var(--dash-text-secondary)]">Nothing to flag.</p>
				{/if}
				<div class="space-y-3">
					<!-- Evidence, not vocabulary. The skills strip below answers "does this
		     document say the words this job asks for"; this one answers "does it
		     show the work". A missing keyword costs you a search hit, a missing
		     bullet costs you the proof. The bar is comparative: only things
		     ranking above half of what this document DOES show, so a sensible
		     selection says nothing at all. -->
					{#if hiddenEvidence.length > 0}
						<div class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
							<p class="flex items-start gap-2 text-xs text-[var(--dash-text)]">
								<FontAwesomeIcon icon={faEyeSlash} class="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
								<span>
									This {docLabel} leaves out
									{hiddenEvidence.length === 1 ? 'something' : `${hiddenEvidence.length} things`} that
									{hiddenEvidence.length === 1 ? 'speaks' : 'speak'} to this job more than half of what
									it does show.
								</span>
							</p>

							<ul class="mt-2 space-y-1.5">
								{#each hiddenEvidence as item (item.entityType + item.entityId)}
									<li
										class="flex items-start justify-between gap-2 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] p-2"
									>
										<span class="min-w-0 flex-1 text-[11px] text-[var(--dash-text-secondary)]">
											{item.label.length > 110
												? item.label.slice(0, 110).trimEnd() + '…'
												: item.label}
										</span>
										{#if activeIsTailored}
											<form method="POST" action="?/includeInTailored" use:enhance={() => () => {}}>
												<input type="hidden" name="entity_type" value={item.entityType} />
												<input type="hidden" name="entity_id" value={item.entityId} />
												<button
													type="submit"
													title="Show this on the version tailored for this job"
													class="shrink-0 rounded border border-[var(--dash-border)] px-1.5 py-0.5 text-[10px] text-[var(--dash-text-secondary)] transition-colors hover:border-amber-500/50 hover:text-amber-700"
												>
													Put it back
												</button>
											</form>
										{/if}
									</li>
								{/each}
							</ul>

							{#if !activeIsTailored}
								<!-- No one-click fix here on purpose: this version's tags belong to
					     every job that uses it, so "put it back" would be a change to
					     all of them. Tailoring makes the exception job-local. -->
								<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
									Putting these back on <strong>{liftTarget}</strong> itself would change it for
									every job that uses it — a {docLabel} tailored for this one keeps the exception here.
								</p>
							{/if}
						</div>
					{/if}

					<!-- Credited by the match, absent from the document as a word. Distinct
		     from the strip below, and shown whether or not a version has been
		     picked: this one is not about which document you send — no version of
		     a profile that never says "SQL" says it. The match counts it through
		     MySQL and PostgreSQL, and a recruiter searching the file for the word
		     finds nothing.

		     The fix is a word on this job's version, not a profile skill. It used
		     to be the other: every add was a second name for a skill the profile
		     already held, since that is what the match credited it through, and it
		     printed on every document by default. -->
					{#if credited.length > 0}
						<div class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3">
							{#if creditedOpen.length > 0}
								<p class="flex items-start gap-2 text-xs text-[var(--dash-text)]">
									<FontAwesomeIcon
										icon={faMagnifyingGlass}
										class="mt-0.5 h-3 w-3 shrink-0 opacity-60"
									/>
									<span>
										This job's match already credits you with
										{creditedOpen.length === 1 ? 'this' : 'these'}, through related skills you have
										— but your {docLabel} never lists {creditedOpen.length === 1 ? 'it' : 'them'} by name{creditedCarried.length ===
										0
											? ', so a keyword search of it finds nothing'
											: ''}.
									</span>
								</p>

								<div class="mt-2 flex flex-wrap gap-1.5">
									{#each creditedOpen as c (c.skill)}
										<AddSkillWord
											skill={c.skill}
											from={c.from}
											groups={wordGroups}
											suggested={c.categoryId}
											anchor={c.anchorSkillId}
											{docType}
											baseSlug={pickerBase}
										/>
									{/each}
								</div>

								{#if creditedCarried.length > 0}
									<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
										Already on the page inside another skill:
										{#each creditedCarried as c, i (c.skill)}<span>
												{i > 0 ? ', ' : ''}<strong>{c.skill}</strong> in “{c.carriedBy}”
											</span>{/each}. A keyword search finds
										{creditedCarried.length === 1 ? 'it' : 'them'} there; a reader may not.
									</p>
								{/if}
							{/if}

							{#if creditedAdded.length > 0}
								<div
									class="flex flex-wrap items-center gap-1.5 {creditedOpen.length > 0
										? 'mt-3'
										: ''}"
								>
									<span class="text-[10px] text-[var(--dash-text-secondary)]">
										On this job's {docLabel} as words of their own:
									</span>
									{#each creditedAdded as c (c.skill)}
										{#if c.word}
											<AddSkillWord
												skill={c.word.name}
												from={c.from}
												groups={wordGroups}
												anchor={c.anchorSkillId}
												word={{
													id: c.word.id,
													categoryId: c.word.categoryId,
													beforeSkillId: c.word.beforeSkillId
												}}
												{docType}
												baseSlug={pickerBase}
											/>
										{/if}
									{/each}
								</div>
							{/if}

							{#if creditedOpen.length > 0}
								<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
									{#if tailored && !choseTailored}
										Adding one puts the word on <strong>{tailored.name}</strong>, the version
										tailored for this job, which you aren't sending right now.
									{:else if tailored}
										Adding one puts the word on this job's version only.
									{:else}
										Adding one makes a version of {recorded ? recordedLabel : `your ${docLabel}`} just
										for this job, with the word on it.
									{/if}
									Your profile and your other documents stay as they are.
								</p>
							{/if}
						</div>
					{/if}

					<!-- Required skills the applicant has but this document won't print.
		     Profile-only skills are invisible by design and are stripped from the
		     AI snapshot too, so a generated letter won't raise them either — when
		     the job *requires* one, that silence is the wrong default. -->
					{#if hiddenSkills.length > 0}
						<div class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
							<p class="flex items-start gap-2 text-xs text-[var(--dash-text)]">
								<FontAwesomeIcon icon={faEyeSlash} class="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
								<span>
									This job requires {hiddenSkills.length === 1
										? 'a skill'
										: `${hiddenSkills.length} skills`} you have, but
									{hiddenSkills.length === 1 ? 'it' : 'they'} won't appear on the {docLabel} you're sending.
								</span>
							</p>

							<div class="mt-2 flex flex-wrap gap-1.5">
								{#each hiddenSkills as skill (skill.id)}
									{#if skill.liftable && activeIsTailored}
										<!-- On the tailored version, say it the way the generator says it:
							     an override row, keyed by the version's id. The tag route below
							     edits the SKILL, so it survives the version it was meant for and
							     names that version by slug — which "Keep in my versions"
							     renames. Same visible result here, a job-local decision that
							     travels with the version. -->
										<form
											method="POST"
											action="?/includeInTailored"
											use:enhance={() =>
												async ({ update }) => {
													await update();
													lifted = [...lifted, skill.id];
												}}
										>
											<input type="hidden" name="entity_type" value={OVERRIDE_ENTITIES.skill} />
											<input type="hidden" name="entity_id" value={skill.id} />
											<button
												type="submit"
												title="Show {skill.name} on this job's version"
												class="inline-flex items-center gap-1 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-amber-500/50 hover:text-amber-700"
											>
												<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" />
												{skill.name}
											</button>
										</form>
									{:else if skill.liftable}
										<button
											type="button"
											onclick={() => lift(skill)}
											disabled={lifting !== null}
											title="Add {skill.name} to {liftTarget}"
											class="inline-flex items-center gap-1 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-amber-500/50 hover:text-amber-700 disabled:opacity-70"
										>
											{#if lifting === skill.id}
												<FontAwesomeIcon icon={faCircleNotch} spin class="h-2.5 w-2.5" />
											{:else}
												<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" />
											{/if}
											{skill.name}
										</button>
									{:else}
										<!-- Something other than the profile-only pair holds it back (a
							     hidden category, or a "CV only" tag on a resume), so the
							     one-click lift wouldn't reveal it — don't pretend. -->
										<span
											title="Held back by another rule — edit it in your profile skills"
											class="inline-flex items-center gap-1 rounded border border-dashed border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-xs text-[var(--dash-text-secondary)]"
										>
											{skill.name}
										</span>
									{/if}
								{/each}
							</div>

							<!-- The case against adding them, where there is one. A keyword search
				     for "SQL" already hits "SQL optimization" — so this is a judgement
				     about human readers, and the applicant is better placed to make it
				     than a substring rule is. Stated, not acted on. -->
							{#if carried.length > 0}
								<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
									Already on the page inside another skill:
									{#each carried as skill, i (skill.id)}<span>
											{i > 0 ? ', ' : ''}<strong>{skill.name}</strong> in “{skill.carriedBy}”
										</span>{/each}. A keyword search finds
									{carried.length === 1 ? 'it' : 'them'} there; a reader may not.
								</p>
							{/if}

							<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
								{#if activeIsTailored}
									Adding shows the skill on this job's version only — your other documents are
									untouched.
								{:else}
									Adding puts the skill on <strong>{liftTarget}</strong>.
								{/if}
								Skills you can't add here are held back by another rule — change them in
								<a href={resolve('/(app)/profile/(data)/skills')} class="dash-link">your skills</a>.
							</p>

							{#if liftError}
								<p class="mt-1 text-[10px] text-[var(--dash-error)]">{liftError}</p>
							{/if}
						</div>
					{:else if lifted.length > 0}
						<p class="flex items-center gap-2 text-xs text-[var(--dash-success)]">
							<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
							Every skill this job requires now appears on the document you're sending.
						</p>
					{/if}

					<!-- Last, and in the card's own colours rather than amber. The two above
		     are failures of the document being sent — a required skill it hides,
		     proof it leaves out. This is not: it is the applicant's own decision
		     about which era their resume covers, reported back because tailoring
		     cannot reach past it. Amber said "something is wrong here" about a
		     choice that is usually right, and it said it above the strips that
		     genuinely are wrong. -->
					{#if heldBackRoles.length > 0}
						<div class="rounded-lg border border-[var(--dash-border)] p-3">
							<p class="flex items-start gap-2 text-xs text-[var(--dash-text-secondary)]">
								<FontAwesomeIcon
									icon={faEyeSlash}
									class="mt-0.5 h-3 w-3 shrink-0 text-[var(--dash-text-secondary)]"
								/>
								<span>
									{heldBackRoles.length === 1 ? 'A role' : `${heldBackRoles.length} roles`} you keep off
									this
									{docLabel}
									{heldBackRoles.length === 1 ? 'holds' : 'hold'}
									{heldBackItems === 1 ? 'a bullet' : `${heldBackItems} bullets`} this job asks about.
									Tailoring cannot reach {heldBackRoles.length === 1 ? 'it' : 'them'}: everything
									under a role the document leaves out stays out with it.
								</span>
							</p>

							<ul class="mt-2 space-y-1.5">
								{#each heldBackRoles as role (role.entityType + role.entityId)}
									<li
										class="flex items-start justify-between gap-2 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] p-2"
									>
										<span class="min-w-0 flex-1 text-[11px] text-[var(--dash-text-secondary)]">
											<strong class="font-medium text-[var(--dash-text)]">{role.label}</strong>
											— {role.count === 1 ? '1 bullet' : `${role.count} bullets`} for this job,
											{role.reason === 'profile'
												? 'kept off all your documents'
												: `kept for your ${docType === 'cv' ? 'resume' : 'CV'} only`}
										</span>
										<form method="POST" action="?/setItemState" use:enhance={() => () => {}}>
											<input type="hidden" name="entity_type" value={role.entityType} />
											<input type="hidden" name="entity_id" value={role.entityId} />
											<input type="hidden" name="doc_type" value={docType} />
											<input type="hidden" name="base_slug" value={pickerBase} />
											<input type="hidden" name="on" value="1" />
											<button
												type="submit"
												title="Show this role on the version tailored for this job"
												class="shrink-0 rounded border border-[var(--dash-border)] px-1.5 py-0.5 text-[10px] text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)] hover:text-[var(--dash-primary)]"
											>
												Put this role on
											</button>
										</form>
									</li>
								{/each}
							</ul>

							<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
								This changes {activeIsTailored
									? 'the version built for this job'
									: "this job's own version"} only — your {docLabel} keeps {heldBackRoles.length ===
								1
									? 'it'
									: 'them'} off everywhere else.
							</p>
						</div>
					{/if}
				</div>
			</Card>
		{/if}

		{#if items.length > 0 || tailored}
			<Card padding="lg">
				<div class="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
					<h3 class="flex items-center gap-2 text-sm font-semibold text-[var(--dash-text)]">
						<FontAwesomeIcon icon={faLayerGroup} class="h-3.5 w-3.5 text-[var(--dash-primary)]" />
						What's on it
					</h3>
					{#if tailored}
						<!-- Two answers about one document: what prints, and what was changed
					     against the version it builds on. They were two lists, one above
					     the other, and read as two things. -->
						<div
							role="tablist"
							aria-label="What to list"
							class="inline-flex overflow-hidden rounded-lg border border-[var(--dash-border)] text-xs"
						>
							<button
								type="button"
								role="tab"
								aria-selected={contentsView === 'everything'}
								onclick={() => (contentsView = 'everything')}
								class="px-3 py-1.5 transition-colors {contentsView === 'everything'
									? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
									: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'}"
							>
								Everything <span class="text-[10px] opacity-80">{itemsShowing} of {itemTotal}</span>
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={contentsView === 'changes'}
								onclick={() => (contentsView = 'changes')}
								class="border-l border-[var(--dash-border)] px-3 py-1.5 transition-colors {contentsView ===
								'changes'
									? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
									: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'}"
							>
								Changes <span class="text-[10px] opacity-80">{changeCount}</span>
							</button>
						</div>
					{:else}
						<span class="text-xs text-[var(--dash-text-secondary)]">
							{itemsShowing} of {itemTotal} items print
						</span>
					{/if}
				</div>

				<!-- Which document the switches below edit, said before the first one.
			     Everything else on this page is about the document being SENT; this
			     section is about the tailored version whether or not it is sent. -->
				<p class="text-xs text-[var(--dash-text-secondary)]">
					{#if tailored}
						<span class="font-medium text-[var(--dash-text)]">{tailored.name}</span>, the {docLabel}
						tailored for this job{#if !choseTailored}, which you aren't sending right now{/if}.
						Changes here apply to this job only; your versions and your profile stay as they are.
					{:else}
						<span class="font-medium text-[var(--dash-text)]">{recordedLabel}</span>. Changing
						anything here makes a version of it just for this job, and {recordedLabel} itself stays as
						it is.
					{/if}
				</p>

				{#if tailored}
					<TailoredActions
						{tailored}
						{versions}
						{docType}
						{changeCount}
						recordedHere={choseTailored}
						{profileMovedOn}
						template={app.cv_template_sent}
						locale={app.cv_locale_sent}
					/>
				{/if}

				<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
					{#if tailored && contentsView === 'changes'}
						<TailoredDetails
							{tailored}
							{decisions}
							words={jobWords}
							{gaps}
							{docType}
							baseName={tailoredBaseName}
							{lastRun}
						/>
					{:else if items.length > 0}
						<ItemPicker {items} {wordings} {docType} baseSlug={pickerBase} />
					{:else}
						<p class="text-xs text-[var(--dash-text-secondary)]">
							Nothing on this {docLabel} to list yet.
						</p>
					{/if}
				</div>
			</Card>
		{/if}
	</div>
</div>
