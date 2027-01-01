/**
 * The applicant's own changes to an application's version.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import {
	applications,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions
} from '#lib/server/db/schema.ts';
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { OVERRIDE_ENTITIES, tailoredSlugFor } from '#lib/version-overrides.ts';
import {
	FIELD_VARIANT_ENTITY,
	FIELD_VARIANT_VALUE,
	isPrintedVariantField,
	variantFieldLabel,
	variantsForTarget,
	variantTargetKey,
	type VariantEntity
} from '#lib/field-variants.ts';
import {
	createFieldVariant,
	deleteVersionText,
	isVariantOwned,
	listFieldVariants,
	loadFieldVariants,
	rewriteVersionText,
	ownFieldText,
	setVersionWording,
	wordingIn,
	wordingTranslations,
	type WordingTranslations
} from '#lib/server/profile/field-variants.ts';
import { getResumeTemplate } from '#lib/server/profile/resume-templates.ts';
import { storeTranslation } from '#lib/server/profile/translations.ts';
import { templateForStorage } from '#lib/resume-templates.ts';
import { BASE_LOCALE, isKnownLocale } from '#lib/resume-translations.ts';
import {
	chainToggles,
	CONTACT_FIELDS,
	otherContactFields,
	withContact
} from '#lib/resume-contact-fields.ts';
import { holdVersions } from '#lib/server/profile/anonymity.ts';
import {
	removeStoredPdfs,
	storedPdfs,
	type StoredPdfs
} from '#lib/server/profile/stored-version-pdfs.ts';
import { versionChain } from '#lib/server/profile/skill-words.ts';
import { provenanceFor } from '#lib/match-provenance.ts';
import { type ProfileRow, text, asStringArray } from './shared';
import { upsertTailoredVersion, defaultBaseSlug } from './store';
import { jobMatchRead } from './decisions';

/**
 * Whether this profile holds the item an override is about to name.
 *
 * An override names its item by id alone, so a row can be written for somebody
 * else's bullet. The renderer is scoped by the tree and prints nothing for it,
 * which is how a gap here would go unnoticed. A wording's owner is checked the
 * same way, where the row is written rather than where it is read.
 */
function profileHoldsItem(profile: ProfileRow, entityType: string, entityId: number): boolean {
	const holds = (list: ReadonlyArray<{ id: number }> | null | undefined) =>
		(list ?? []).some((item) => item.id === entityId);
	const roles = profile.work_experiences ?? [];
	const groups = profile.tech_skill_categories ?? [];
	switch (entityType) {
		case OVERRIDE_ENTITIES.workExperience:
			return holds(roles);
		case OVERRIDE_ENTITIES.achievement:
			return roles.some((role) => holds(role.work_experience_achievements));
		case OVERRIDE_ENTITIES.technology:
			return roles.some((role) => holds(role.work_experience_technologies));
		case OVERRIDE_ENTITIES.roleProject:
			return roles.some((role) => holds(role.work_experience_projects));
		case OVERRIDE_ENTITIES.sideProject:
			return holds(profile.side_projects);
		case OVERRIDE_ENTITIES.skillCategory:
			return holds(groups);
		case OVERRIDE_ENTITIES.skill:
			return groups.some((group) => holds(group.tech_skills));
		case OVERRIDE_ENTITIES.education:
			return holds(profile.educations);
		case OVERRIDE_ENTITIES.reference:
			return holds(profile.references);
		default:
			return false;
	}
}

/**
 * Show or hide one item on this application's version, creating that version if
 * it does not exist yet.
 *
 * Creating on demand is the point. Noticing that the version you picked leaves
 * out a bullet your CV has, and wanting it for this one job, IS tailoring —
 * asking someone to first generate a tailored version and then find the same
 * item again in its diff made a two-step ceremony out of one intent. The
 * version it makes here holds nothing but the change asked for; a later run
 * fills in the rest without touching it, because this is recorded as the
 * applicant's own.
 *
 * Every toggle is recorded, including one that puts an item back the way the
 * base version has it. That one used to delete the row instead, to keep the
 * sidecar a pure diff, and it made "put it back" the one choice a regeneration
 * could overrule: the run had hidden a bullet once, nothing stood in its way,
 * and it hid it again. A row that agrees with the base is how the applicant says
 * "I looked at this one", which is the one thing a run has to respect.
 */
export async function setItemStateForApplication(opts: {
	profileId: number;
	applicationId: number;
	baseSlug: string;
	entityType: string;
	entityId: number;
	on: boolean;
	/** The hidden role or group it is in, shown along with it: it can't print without. */
	within?: { entityType: string; entityId: number } | null;
}): Promise<{ versionSlug: string; created: boolean }> {
	const { profileId, applicationId, baseSlug, entityType, entityId, on } = opts;
	const within = on ? (opts.within ?? null) : null;

	// A wording is the one entity here that is not reachable from the profile
	// tree below, so it is checked on its own. Picks made from the version page
	// go through /api/field-variants/pick, which validates the same thing plus
	// the field.
	if (
		entityType === OVERRIDE_ENTITIES.fieldVariant &&
		!(await isVariantOwned(entityId, profileId))
	) {
		throw new Error('Wording not found');
	}

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found');
	if (
		entityType !== OVERRIDE_ENTITIES.fieldVariant &&
		!profileHoldsItem(profile, entityType, entityId)
	) {
		throw new Error('Item not found');
	}
	if (within && !profileHoldsItem(profile, within.entityType, within.entityId)) {
		throw new Error('Item not found');
	}

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: { job: { columns: { title: true, company: true } } }
	});
	if (!application) throw new Error('Application not found');

	const existing = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});

	const versionId =
		existing?.id ??
		(await upsertTailoredVersion({
			profileId,
			applicationId,
			baseSlug,
			jobTitle: text(application.job?.title),
			company: text(application.job?.company)
		}));
	const versionSlug = existing?.slug ?? tailoredSlugFor(applicationId);

	const now = new Date();
	const action = on ? 'include' : 'exclude';
	const reason = on ? 'you chose to show this' : 'you chose to hide this';
	const row = (type: string, id: number) => ({
		version_id: versionId,
		entity_type: type,
		entity_id: id,
		action,
		reason,
		source: 'user',
		date_created: now,
		date_updated: now
	});
	const item = row(entityType, entityId);
	const insert = db.insert(profile_version_overrides);
	await (
		within ? insert.values([row(within.entityType, within.entityId), item]) : insert.values(item)
	).onConflictDoUpdate({
		target: [
			profile_version_overrides.version_id,
			profile_version_overrides.entity_type,
			profile_version_overrides.entity_id
		],
		set: { action, sort: null, reason, source: 'user', date_updated: now }
	});

	return { versionSlug, created: !existing };
}

/**
 * Show or hide one contact detail on this application's version, creating that
 * version if it does not exist yet, as a toggle does.
 *
 * Kept in the version's `toggles`, as on a general version
 * (resume-contact-fields.ts), and not stamped on it: `date_updated` says when a
 * run last decided this document.
 *
 * Hiding one takes down every PDF stored for the version in the same step, since
 * they still show it. They come back as `takenDown`, for the caller to make again.
 */
export async function setContactForApplication(opts: {
	profileId: number;
	applicationId: number;
	baseSlug: string;
	key: string;
	on: boolean;
}): Promise<{ versionSlug: string; created: boolean; takenDown: StoredPdfs[] }> {
	const { profileId, applicationId, baseSlug, key, on } = opts;
	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found');
	const known = [...CONTACT_FIELDS, ...otherContactFields(profile.other_profiles)];
	if (!known.some((field) => field.key === key)) throw new Error('Contact detail not found');

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: { job: { columns: { title: true, company: true } } }
	});
	if (!application) throw new Error('Application not found');

	return inDirectTransaction(async () => {
		// A PDF being stored waits for this, or sees it.
		await holdVersions(profileId, 'update');
		const existing = await db.query.profile_versions.findFirst({
			where: and(
				eq(profile_versions.profile_id, profileId),
				eq(profile_versions.application_id, applicationId)
			),
			columns: { id: true, slug: true }
		});
		const versionId =
			existing?.id ??
			(await upsertTailoredVersion({
				profileId,
				applicationId,
				baseSlug,
				jobTitle: text(application.job?.title),
				company: text(application.job?.company)
			}));

		const versions = await db.query.profile_versions.findMany({
			where: eq(profile_versions.profile_id, profileId),
			columns: { id: true, toggles: true },
			with: { extension_links: { columns: { extended_id: true } } }
		});
		const togglesOf = (id: number) => versions.find((version) => version.id === id)?.toggles;
		const inherited = chainToggles(versionChain(versions, versionId).slice(1).map(togglesOf));
		await db
			.update(profile_versions)
			.set({ toggles: withContact(togglesOf(versionId), key, on, inherited) })
			.where(eq(profile_versions.id, versionId));

		const versionSlug = existing?.slug ?? tailoredSlugFor(applicationId);
		const takenDown = on ? [] : await storedPdfs(profileId, [versionSlug]);
		if (!on) await removeStoredPdfs(profileId, [versionSlug]);
		return { versionSlug, created: !existing, takenDown };
	});
}

/**
 * Set what this application's document says for one field that has wordings —
 * the profile's title, a role's position, any field with alternatives — creating the job's version if it
 * does not exist yet, as a toggle does.
 *
 * `choice` is one of the field's existing wordings, the profile's own value, or
 * text written here. Written text is the case this exists for: an agency asks
 * for a title for this one job. Without it that meant going to the profile to
 * add an alternative, then to the version to pick it — two pages for one
 * intent, and for a title on three roles, six. Here the text is saved for this
 * job's version alone and picked in one step. It is not offered to other jobs,
 * writing it again changes it, and choosing anything else drops it.
 *
 * Text that is already one of the field's wordings picks that one rather than
 * adding a copy, and text that is the profile's own value picks nothing: the
 * list should not grow a second entry for a title typed twice.
 *
 * Text written on a translated document is that language's, and is stored as the
 * translation of this job's wording. Its English text is what the document said
 * before, and so are its other translations: in another language the document
 * goes on saying what it said.
 */
export async function setWordingForApplication(opts: {
	profileId: number;
	applicationId: number;
	/** What a version made here builds on; '' falls back as a run's does. */
	baseSlug: string;
	entity: VariantEntity;
	entityId: number;
	field: string;
	/** An existing wording's id, null for the profile's own value, or text written for this job. */
	choice: number | null | { text: string };
	/** The language of the document it was written on; none is English. */
	locale?: string | null;
}): Promise<{ versionSlug: string; created: boolean }> {
	const { profileId, applicationId, baseSlug, entity, entityId, field, choice } = opts;
	// A field no document prints has nothing for a document to say differently.
	if (!isPrintedVariantField(entity, field)) throw new Error('Item not found');

	// The row whose field this is: confirms it belongs to the profile, and gives
	// the field's own value to compare written text against.
	const own = await ownFieldText(profileId, entity, entityId, field);
	if (own === null) throw new Error('Item not found');

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: { job: { columns: { title: true, company: true } } }
	});
	if (!application) throw new Error('Application not found');

	const what = variantFieldLabel(entity, field).toLowerCase();
	// Compared to the letter: a capital put right on the page is a change. A form
	// sends its line breaks as CRLF.
	const plain = (value: string) => value.replace(/\r\n?/g, '\n').trim();
	const written = choice !== null && typeof choice === 'object' ? plain(choice.text) : null;
	const locale = opts.locale && isKnownLocale(opts.locale) ? opts.locale : BASE_LOCALE;
	if (written === '') throw new Error('Write the wording first.');
	const existingVersion = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	const options = variantsForTarget(
		await listFieldVariants(profileId, {
			ofVersions: existingVersion ? [existingVersion.id] : []
		}),
		entity,
		entityId,
		field
	);
	// Checked before a version is made for it: the id is the form's, and a
	// wording of another field would otherwise leave an empty version behind.
	if (typeof choice === 'number' && !options.some((v) => v.id === choice)) {
		throw new Error('Wording not found');
	}
	const versionId =
		existingVersion?.id ??
		(await upsertTailoredVersion({
			profileId,
			applicationId,
			baseSlug,
			jobTitle: text(application.job?.title),
			company: text(application.job?.company)
		}));
	const versionSlug = existingVersion?.slug ?? tailoredSlugFor(applicationId);

	const translate = (id: number, language: string, text: string) =>
		storeTranslation(
			profileId,
			{ entity: FIELD_VARIANT_ENTITY, id, field: FIELD_VARIANT_VALUE, locale: language },
			text
		);
	/** The text written for this job before, which is rewritten rather than added to. */
	const mine = options.find((v) => v.version_id === versionId);
	let variantId: number | null;
	let reason = `you chose this ${what} for this job`;
	if (written === null) {
		variantId = typeof choice === 'number' ? choice : null;
	} else {
		const ownText = { id: null, value: own };
		const texts =
			mine || locale !== BASE_LOCALE
				? await wordingTranslations(
						profileId,
						{ entity, entityId, field },
						options.map((v) => v.id)
					)
				: (new Map() as WordingTranslations);
		const says = (text: { id: number | null; value: string }, language: string) =>
			plain(wordingIn(texts, text, language));
		// Picking another text drops this job's, so not while that says something
		// of its own in another language.
		const elsewhere = mine
			? [BASE_LOCALE, ...(texts.get(mine.id)?.keys() ?? [])].filter((l) => l !== locale)
			: [];
		const same = [ownText, ...options.filter((v) => v !== mine)].find(
			(text) =>
				says(text, locale) === written &&
				elsewhere.every((l) => mine && says(text, l) === says(mine, l))
		);
		variantId = same ? same.id : (mine?.id ?? null);
		if (!same && !mine) {
			let before: { id: number | null; value: string } = ownText;
			if (locale !== BASE_LOCALE) {
				const slug = templateForStorage(application.cv_template_sent);
				const template = slug ? await getResumeTemplate(profileId, slug) : null;
				const printed = await loadFieldVariants(profileId, versionId, undefined, template?.id);
				before = printed.picked.get(variantTargetKey(entity, entityId, field)) ?? ownText;
			}
			const created = await createFieldVariant({
				profileId,
				entity,
				entityId,
				field,
				label: (
					text(application.job?.company).trim() ||
					text(application.job?.title).trim() ||
					'For one job'
				).slice(0, 255),
				value: locale === BASE_LOCALE ? written : before.value,
				versionId
			});
			variantId = created.id;
			if (locale !== BASE_LOCALE) {
				for (const [language, text] of texts.get(before.id) ?? []) {
					if (language !== locale) await translate(created.id, language, text);
				}
				await translate(created.id, locale, written);
			}
			reason = `you wrote this ${what} for this job`;
		} else if (!same && mine) {
			if (locale === BASE_LOCALE) await rewriteVersionText(mine.id, written);
			else await translate(mine.id, locale, written);
			reason = `you wrote this ${what} for this job`;
		}
	}
	if (variantId === null) reason = `you chose your own ${what} for this job`;

	const set = await setVersionWording({
		profileId,
		versionId,
		entity,
		entityId,
		field,
		variantId,
		reason
	});
	if (!set) throw new Error('Wording not found');
	if (mine && variantId !== mine.id) await deleteVersionText(mine.id);

	return { versionSlug, created: !existingVersion };
}

/**
 * Put the job's own word for a skill on this application's version, creating
 * that version if it does not exist yet, as a toggle does.
 *
 * For the words the match credits through a related skill while nothing on the
 * profile says them (see server/profile/skill-words.ts). It stays a word of
 * THIS job's: it has to be one the job lists, and a name the profile already
 * holds is refused, since showing that skill here is the fix and a second copy
 * under the same name is not.
 *
 * Adding a word the version already has moves it instead: to the group and the
 * place given, which is how the page repositions one.
 */
export async function addSkillWordForApplication(opts: {
	profileId: number;
	applicationId: number;
	/** What a version made here builds on; '' falls back as a run's does. */
	baseSlug: string;
	docType: string;
	name: string;
	categoryId: number;
	/** The skill in that group it goes in front of; null puts it at the end. */
	beforeSkillId?: number | null;
}): Promise<{ versionSlug: string; created: boolean }> {
	const { profileId, applicationId, baseSlug, docType, categoryId } = opts;
	const beforeSkillId = opts.beforeSkillId ?? null;
	const name = opts.name.trim();
	if (!name || name.length > 255) throw new Error('Name the word to add.');
	const lower = name.toLowerCase();

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found');
	const groups = profile.tech_skill_categories ?? [];
	const group = groups.find((g) => g.id === categoryId);
	if (!group) throw new Error('Skill group not found');
	// A place in another group would print nothing different from no place at
	// all, and say otherwise in the review.
	if (beforeSkillId !== null && !(group.tech_skills ?? []).some((s) => s.id === beforeSkillId)) {
		throw new Error('That position is not in the chosen skill group.');
	}
	const twin = groups
		.flatMap((group) => group.tech_skills ?? [])
		.find((skill) => text(skill.name).toLowerCase() === lower);
	if (twin) {
		throw new Error(
			`Your profile already has “${text(twin.name)}”. Show that skill on this version instead.`
		);
	}

	const application = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		with: {
			job: {
				columns: {
					id: true,
					title: true,
					company: true,
					skills_required: true,
					skills_preferred: true
				}
			}
		}
	});
	if (!application?.job) throw new Error('This application has no job to take the word from.');
	const job = application.job;
	const asked = [...asStringArray(job.skills_required), ...asStringArray(job.skills_preferred)];
	// The posting's spelling, not whatever the form sent: it is the word a
	// keyword search will look for.
	const spelled = asked.find((skill) => skill.trim().toLowerCase() === lower)?.trim();
	if (!spelled) throw new Error(`This job doesn't list “${name}”.`);

	// Why it is here, in the match's own terms: which skill of the applicant's
	// earned the word, when the match recorded one.
	const via = provenanceFor((await jobMatchRead(profileId, job.id)).details, spelled);
	const reason = via?.from
		? `this job asks for it; your match credits it through ${via.from}`
		: via
			? 'this job asks for it; your match infers it from your profile'
			: 'this job asks for it';

	const existing = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	// The strip offers this before anything is recorded, when the base the page
	// would pass is the plain document, and a version built on that ignores
	// every version tag; the run falls back the same way. See defaultBaseSlug.
	const versionId =
		existing?.id ??
		(await upsertTailoredVersion({
			profileId,
			applicationId,
			baseSlug: baseSlug || (await defaultBaseSlug(profileId, docType)),
			jobTitle: text(job.title),
			company: text(job.company)
		}));
	const versionSlug = existing?.slug ?? tailoredSlugFor(applicationId);

	// One row per word whatever its case, so a second add moves it rather than
	// printing it twice.
	const now = new Date();
	const onVersion =
		(await db.query.profile_version_skill_words.findMany({
			where: eq(profile_version_skill_words.version_id, versionId),
			columns: { id: true, name: true }
		})) ?? [];
	const same = onVersion.find((word) => word.name.trim().toLowerCase() === lower);
	if (same) {
		await db
			.update(profile_version_skill_words)
			.set({
				name: spelled,
				category_id: categoryId,
				before_skill_id: beforeSkillId,
				reason,
				date_updated: now
			})
			.where(eq(profile_version_skill_words.id, same.id));
	} else {
		await db.insert(profile_version_skill_words).values({
			version_id: versionId,
			category_id: categoryId,
			before_skill_id: beforeSkillId,
			name: spelled,
			reason,
			date_created: now,
			date_updated: now
		});
	}

	return { versionSlug, created: !existing };
}

/** Take one of this application's words back off its version. */
export async function removeSkillWordForApplication(opts: {
	profileId: number;
	applicationId: number;
	wordId: number;
}): Promise<{ versionSlug: string | null }> {
	const { profileId, applicationId, wordId } = opts;
	// Ownership: the word must sit on the version owned by THIS application,
	// which must belong to the selected profile.
	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	if (!version) throw new Error('No tailored version for this application');

	await db
		.delete(profile_version_skill_words)
		.where(
			and(
				eq(profile_version_skill_words.id, wordId),
				eq(profile_version_skill_words.version_id, version.id)
			)
		);
	return { versionSlug: version.slug };
}
