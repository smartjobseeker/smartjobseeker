/**
 * The applicant's own changes to an application's version.
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	applications,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions
} from '#lib/server/db/schema.ts';
import { getProfileByIdentifier } from '#lib/server/profile/default.ts';
import { OVERRIDE_ENTITIES, tailoredSlugFor } from '#lib/version-overrides.ts';
import { undoneDecision } from '#lib/tailoring.ts';
import {
	isPrintedVariantField,
	sameWording,
	variantFieldLabel,
	variantsForTarget,
	type VariantEntity
} from '#lib/field-variants.ts';
import {
	createFieldVariant,
	isVariantOwned,
	listFieldVariants,
	ownFieldText,
	setVersionWording
} from '#lib/server/profile/field-variants.ts';
import { provenanceFor } from '#lib/match-provenance.ts';
import { type ProfileRow, text, asStringArray } from './shared';
import { upsertTailoredVersion, defaultBaseSlug } from './store';
import { jobMatchRead } from './decisions';

/**
 * Whether this profile holds the item an override is about to name.
 *
 * An override names its item by id alone, and the review diff prints the item's
 * text by looking that id up with no profile in the question (see
 * describeOverrides). A row written for somebody else's bullet would put their
 * words on this applicant's page. The renderer is scoped by the tree and prints
 * nothing for it, which is how the gap went unnoticed. A wording's owner is
 * checked the same way, where the row is written rather than where it is read.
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
 * "I looked at this one", which is the one thing a run has to respect. The
 * review tells those rows apart from changes (see `keptAsBase`).
 */
export async function setItemStateForApplication(opts: {
	profileId: number;
	applicationId: number;
	baseSlug: string;
	entityType: string;
	entityId: number;
	on: boolean;
}): Promise<{ versionSlug: string; created: boolean }> {
	const { profileId, applicationId, baseSlug, entityType, entityId, on } = opts;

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
	await db
		.insert(profile_version_overrides)
		.values({
			version_id: versionId,
			entity_type: entityType,
			entity_id: entityId,
			action,
			reason,
			source: 'user',
			date_created: now,
			date_updated: now
		})
		.onConflictDoUpdate({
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
 * Set what this application's document says for one field that has wordings —
 * the profile's title, a role's position, any field with alternatives — creating the job's version if it
 * does not exist yet, as a toggle does.
 *
 * `choice` is one of the field's existing wordings, the profile's own value, or
 * text written here. Written text is the case this exists for: an agency asks
 * for a title for this one job. Without it that meant going to the profile to
 * add an alternative, then to the version to pick it — two pages for one
 * intent, and for a title on three roles, six. Here the text is saved as a
 * wording of that field and picked for this job in one step, so it is also in
 * the list the next time a job wants it.
 *
 * Text that is already one of the field's wordings picks that one rather than
 * adding a copy, and text that is the profile's own value picks nothing: the
 * list should not grow a second entry for a title typed twice.
 *
 * A new wording is named after the company it was written for, and its "when
 * to use it" note says the kind of role, because that is all that is known
 * about when it applies and it is what a later tailoring run has to match a
 * job against. Both are the applicant's to change on the profile.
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
	const options = variantsForTarget(await listFieldVariants(profileId), entity, entityId, field);
	let variantId: number | null;
	let reason: string;
	if (choice === null) {
		variantId = null;
		reason = `you chose your own ${what} for this job`;
	} else if (typeof choice === 'number') {
		// Checked before a version is made for it: the id is the form's, and a
		// wording of another field would otherwise leave an empty version behind.
		if (!options.some((v) => v.id === choice)) throw new Error('Wording not found');
		variantId = choice;
		reason = `you chose this ${what} for this job`;
	} else {
		const written = choice.text.trim();
		if (!written) throw new Error('Write the wording first.');
		const existing = options.find((v) => sameWording(v.value, written));
		if (sameWording(own, written)) {
			variantId = null;
			reason = `you chose your own ${what} for this job`;
		} else if (existing) {
			variantId = existing.id;
			reason = `you chose this ${what} for this job`;
		} else {
			const jobTitle = text(application.job?.title).trim();
			const created = await createFieldVariant({
				profileId,
				entity,
				entityId,
				field,
				label: (text(application.job?.company).trim() || jobTitle || 'For one job').slice(0, 255),
				value: written,
				note: jobTitle ? `roles like ${jobTitle}` : null
			});
			variantId = created.id;
			reason = `you wrote this ${what} for this job`;
		}
	}

	const existingVersion = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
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

	const written = await setVersionWording({
		profileId,
		versionId,
		entity,
		entityId,
		field,
		variantId,
		reason
	});
	if (!written) throw new Error('Wording not found');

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

/**
 * Put one item back on the version already tailored for this application.
 *
 * The one-click fixes in the page's checks ("Put it back", a required skill the
 * document hides) are only offered once that version is the one being sent, so
 * unlike a toggle this never creates a version. A missing one means the page is
 * out of date, and making one here would record a document nobody looked at.
 */
export async function includeInTailoredVersion(opts: {
	profileId: number;
	applicationId: number;
	entityType: string;
	entityId: number;
}): Promise<{ versionSlug: string | null }> {
	const { profileId, applicationId, entityType, entityId } = opts;

	const profile = await getProfileByIdentifier(profileId);
	if (!profile) throw new Error('Profile not found');
	if (!profileHoldsItem(profile, entityType, entityId)) throw new Error('Item not found');

	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	if (!version) throw new Error('No tailored version for this application');

	const now = new Date();
	await db
		.insert(profile_version_overrides)
		.values({
			version_id: version.id,
			entity_type: entityType,
			entity_id: entityId,
			action: 'include',
			reason: 'you asked for this back',
			source: 'user',
			date_created: now,
			date_updated: now
		})
		.onConflictDoUpdate({
			target: [
				profile_version_overrides.version_id,
				profile_version_overrides.entity_type,
				profile_version_overrides.entity_id
			],
			set: {
				action: 'include',
				sort: null,
				reason: 'you asked for this back',
				source: 'user',
				date_updated: now
			}
		});

	return { versionSlug: version.slug };
}

/**
 * Take back one decision on this application's version, and keep it taken back.
 *
 * Tailoring's decisions are reversed into the applicant's own. Deleting the row,
 * which is what this used to do, returned the item to the base and left the
 * next regeneration free to make the same call again, so an "Undo" held only
 * until somebody pressed Regenerate. What the reversal is depends on what was
 * decided; see `undoneDecision`.
 *
 * The applicant's own decision is deleted instead. It is theirs to take back,
 * and what the item falls back to is the base as it stands.
 */
export async function undoDecision(opts: {
	profileId: number;
	applicationId: number;
	decisionId: number;
}): Promise<{ versionSlug: string | null }> {
	const { profileId, applicationId, decisionId } = opts;

	// Ownership: the row must belong to a version owned by THIS application,
	// which must belong to the selected profile.
	const version = await db.query.profile_versions.findFirst({
		where: and(
			eq(profile_versions.profile_id, profileId),
			eq(profile_versions.application_id, applicationId)
		),
		columns: { id: true, slug: true }
	});
	if (!version) throw new Error('No tailored version for this application');

	const thisRow = () =>
		and(
			eq(profile_version_overrides.id, decisionId),
			eq(profile_version_overrides.version_id, version.id)
		);
	const row = await db.query.profile_version_overrides.findFirst({
		where: thisRow(),
		columns: { id: true, entity_type: true, action: true, sort: true, source: true }
	});
	// Already gone, from a second tab or a regeneration in between.
	if (!row) return { versionSlug: version.slug };

	if (row.source === 'user') {
		await db.delete(profile_version_overrides).where(thisRow());
		return { versionSlug: version.slug };
	}

	const undone = undoneDecision(row);
	await db
		.update(profile_version_overrides)
		.set({
			action: undone.action,
			sort: null,
			reason: undone.reason,
			source: 'user',
			date_updated: new Date()
		})
		.where(thisRow());
	return { versionSlug: version.slug };
}
