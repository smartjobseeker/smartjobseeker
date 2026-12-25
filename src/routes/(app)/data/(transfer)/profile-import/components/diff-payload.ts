/** What the server is asked to apply: the changes in a review that are ticked. */
import type { ResumeDataDiff } from '#lib/resume-diff.ts';
import type { DiffApplyPayload } from '#lib/server/resume/apply-diff.ts';

/**
 * What a `fields` bag in this payload actually holds.
 *
 * Every value reaching it has been through `normalize()` in resume-diff.ts,
 * which does `String(value).trim()`. So a bag is a string map however the
 * payload's own field types read — including for graduationYear,
 * yearsExperience and stars, which apply-diff hands to integer columns and
 * Postgres coerces. That is why each bag is cast where it is attached, rather
 * than declared as a field type it does not hold.
 */
type DiffFields = Record<string, string | undefined>;

/**
 * One "modified" entry of a payload section, as that section declares it.
 *
 * Spelled out per section rather than as `Modification<K>`: not every section
 * of the payload has a `modified` array (basics does not), so a generic could
 * not be proven to index one.
 */
type WorkMod = NonNullable<NonNullable<DiffApplyPayload['work']>['modified']>[number];
type EducationMod = NonNullable<NonNullable<DiffApplyPayload['education']>['modified']>[number];
type SkillMod = NonNullable<NonNullable<DiffApplyPayload['skills']>['modified']>[number];
type LanguageMod = NonNullable<NonNullable<DiffApplyPayload['languages']>['modified']>[number];
type ProjectMod = NonNullable<NonNullable<DiffApplyPayload['projects']>['modified']>[number];
type CertificateMod = NonNullable<
	NonNullable<DiffApplyPayload['certificates']>['modified']
>[number];
type ReferenceMod = NonNullable<NonNullable<DiffApplyPayload['references']>['modified']>[number];

// Build the payload from current diff state
export function buildPayload(diff: ResumeDataDiff): DiffApplyPayload {
	const payload: DiffApplyPayload = {};

	// Basics
	const enabledBasics: Record<string, string | undefined> = {};
	for (const field of diff.basics) {
		if (field.changed && field.enabled) {
			enabledBasics[field.field] = field.incoming;
		}
	}
	if (Object.keys(enabledBasics).length > 0) {
		payload.basics = enabledBasics as DiffApplyPayload['basics'];
	}

	// Work
	const workPayload: DiffApplyPayload['work'] = {
		added: [],
		modified: [],
		removed: []
	};
	for (const item of diff.work) {
		if (!item.enabled) continue;
		if (item.type === 'added' && item.incoming) {
			workPayload.added!.push(item.incoming);
		} else if (item.type === 'removed' && item.current) {
			workPayload.removed!.push(`${item.current.name}|||${item.current.position}`);
		} else if (item.type === 'modified' && item.current && item.incoming) {
			const fields: DiffFields = {};
			for (const fd of item.fieldDiffs ?? []) {
				if (fd.changed && fd.enabled) {
					fields[fd.field] = fd.incoming;
				}
			}
			const mod: WorkMod = {
				matchKey: `${item.current.name}|||${item.current.position}`,
				fields: fields as WorkMod['fields']
			};

			// Handle nested diffs
			for (const nd of item.nestedDiffs ?? []) {
				const addKey = nd.field === 'achievements' ? 'addAchievements' : 'addTechnologies';
				const removeKey = nd.field === 'achievements' ? 'removeAchievements' : 'removeTechnologies';

				const toAdd = nd.added.filter((_, i) => nd.addedEnabled[i]);
				const toRemove = nd.removed.filter((_, i) => nd.removedEnabled[i]);

				if (toAdd.length > 0) mod[addKey] = toAdd;
				if (toRemove.length > 0) mod[removeKey] = toRemove;
			}

			workPayload.modified!.push(mod);
		}
	}
	if (
		workPayload.added!.length > 0 ||
		workPayload.modified!.length > 0 ||
		workPayload.removed!.length > 0
	) {
		payload.work = workPayload;
	}

	// Education
	const eduPayload: DiffApplyPayload['education'] = {
		added: [],
		modified: [],
		removed: []
	};
	for (const item of diff.education) {
		if (!item.enabled) continue;
		if (item.type === 'added' && item.incoming) {
			eduPayload.added!.push(item.incoming);
		} else if (item.type === 'removed' && item.current) {
			eduPayload.removed!.push(`${item.current.institution}|||${item.current.area ?? ''}`);
		} else if (item.type === 'modified' && item.current) {
			const fields: DiffFields = {};
			for (const fd of item.fieldDiffs ?? []) {
				if (fd.changed && fd.enabled) fields[fd.field] = fd.incoming;
			}
			eduPayload.modified!.push({
				matchKey: `${item.current.institution}|||${item.current.area ?? ''}`,
				fields: fields as EducationMod['fields']
			});
		}
	}
	if (
		eduPayload.added!.length > 0 ||
		eduPayload.modified!.length > 0 ||
		eduPayload.removed!.length > 0
	) {
		payload.education = eduPayload;
	}

	// Skills
	const skillsPayload: DiffApplyPayload['skills'] = {
		added: [],
		modified: [],
		removed: []
	};
	for (const cat of diff.skills) {
		if (!cat.enabled) continue;
		if (cat.type === 'added' && cat.incoming) {
			skillsPayload.added!.push(cat.incoming);
		} else if (cat.type === 'removed' && cat.current) {
			skillsPayload.removed!.push(cat.current.name);
		} else if (cat.type === 'modified' && cat.current) {
			const mod: SkillMod = { matchKey: cat.current.name };

			const addSkills: NonNullable<SkillMod['addSkills']> = [];
			const removeSkills: string[] = [];
			const modifySkills: NonNullable<SkillMod['modifySkills']> = [];

			for (const sd of cat.skillDiffs ?? []) {
				if (!sd.enabled) continue;
				if (sd.type === 'added' && sd.incoming) {
					addSkills.push(sd.incoming);
				} else if (sd.type === 'removed' && sd.current) {
					removeSkills.push(sd.current.name);
				} else if (sd.type === 'modified' && sd.current) {
					const fields: DiffFields = {};
					for (const fd of sd.fieldDiffs ?? []) {
						if (fd.changed && fd.enabled) fields[fd.field] = fd.incoming;
					}
					if (Object.keys(fields).length > 0) {
						modifySkills.push({
							name: sd.current.name,
							fields: fields as NonNullable<SkillMod['modifySkills']>[number]['fields']
						});
					}
				}
			}

			if (addSkills.length > 0) mod.addSkills = addSkills;
			if (removeSkills.length > 0) mod.removeSkills = removeSkills;
			if (modifySkills.length > 0) mod.modifySkills = modifySkills;

			skillsPayload.modified!.push(mod);
		}
	}
	if (
		skillsPayload.added!.length > 0 ||
		skillsPayload.modified!.length > 0 ||
		skillsPayload.removed!.length > 0
	) {
		payload.skills = skillsPayload;
	}

	// Languages
	const langPayload: DiffApplyPayload['languages'] = {
		added: [],
		modified: [],
		removed: []
	};
	for (const item of diff.languages) {
		if (!item.enabled) continue;
		if (item.type === 'added' && item.incoming) {
			langPayload.added!.push(item.incoming);
		} else if (item.type === 'removed' && item.current) {
			langPayload.removed!.push(item.current.name);
		} else if (item.type === 'modified' && item.current) {
			const fields: DiffFields = {};
			for (const fd of item.fieldDiffs ?? []) {
				if (fd.changed && fd.enabled) fields[fd.field] = fd.incoming;
			}
			langPayload.modified!.push({
				matchKey: item.current.name,
				fields: fields as LanguageMod['fields']
			});
		}
	}
	if (
		langPayload.added!.length > 0 ||
		langPayload.modified!.length > 0 ||
		langPayload.removed!.length > 0
	) {
		payload.languages = langPayload;
	}

	// Projects
	const projPayload: DiffApplyPayload['projects'] = {
		added: [],
		modified: [],
		removed: []
	};
	for (const item of diff.projects) {
		if (!item.enabled) continue;
		if (item.type === 'added' && item.incoming) {
			projPayload.added!.push(item.incoming);
		} else if (item.type === 'removed' && item.current) {
			projPayload.removed!.push(item.current.name);
		} else if (item.type === 'modified' && item.current) {
			const fields: DiffFields = {};
			for (const fd of item.fieldDiffs ?? []) {
				if (fd.changed && fd.enabled) fields[fd.field] = fd.incoming;
			}
			const mod: ProjectMod = {
				matchKey: item.current.name,
				fields: fields as ProjectMod['fields']
			};

			for (const nd of item.nestedDiffs ?? []) {
				const addKey = nd.field === 'achievements' ? 'addAchievements' : 'addTechnologies';
				const removeKey = nd.field === 'achievements' ? 'removeAchievements' : 'removeTechnologies';

				const toAdd = nd.added.filter((_, i) => nd.addedEnabled[i]);
				const toRemove = nd.removed.filter((_, i) => nd.removedEnabled[i]);

				if (toAdd.length > 0) mod[addKey] = toAdd;
				if (toRemove.length > 0) mod[removeKey] = toRemove;
			}

			projPayload.modified!.push(mod);
		}
	}
	if (
		projPayload.added!.length > 0 ||
		projPayload.modified!.length > 0 ||
		projPayload.removed!.length > 0
	) {
		payload.projects = projPayload;
	}

	// Certificates
	const certPayload: DiffApplyPayload['certificates'] = {
		added: [],
		modified: [],
		removed: []
	};
	for (const item of diff.certificates) {
		if (!item.enabled) continue;
		if (item.type === 'added' && item.incoming) {
			certPayload.added!.push(item.incoming);
		} else if (item.type === 'removed' && item.current) {
			certPayload.removed!.push(item.current.name);
		} else if (item.type === 'modified' && item.current) {
			const fields: DiffFields = {};
			for (const fd of item.fieldDiffs ?? []) {
				if (fd.changed && fd.enabled) fields[fd.field] = fd.incoming;
			}
			const mod: CertificateMod = {
				matchKey: item.current.name,
				fields: fields as CertificateMod['fields']
			};
			for (const nd of item.nestedDiffs ?? []) {
				const toAdd = nd.added.filter((_, i) => nd.addedEnabled[i]);
				const toRemove = nd.removed.filter((_, i) => nd.removedEnabled[i]);
				if (toAdd.length > 0) mod.addSkills = toAdd;
				if (toRemove.length > 0) mod.removeSkills = toRemove;
			}
			certPayload.modified!.push(mod);
		}
	}
	if (
		certPayload.added!.length > 0 ||
		certPayload.modified!.length > 0 ||
		certPayload.removed!.length > 0
	) {
		payload.certificates = certPayload;
	}

	// References
	const refPayload: DiffApplyPayload['references'] = {
		added: [],
		modified: [],
		removed: []
	};
	for (const item of diff.references) {
		if (!item.enabled) continue;
		if (item.type === 'added' && item.incoming) {
			refPayload.added!.push(item.incoming);
		} else if (item.type === 'removed' && item.current) {
			refPayload.removed!.push(item.current.author);
		} else if (item.type === 'modified' && item.current) {
			const fields: DiffFields = {};
			for (const fd of item.fieldDiffs ?? []) {
				if (fd.changed && fd.enabled) fields[fd.field] = fd.incoming;
			}
			refPayload.modified!.push({
				matchKey: item.current.author,
				fields: fields as ReferenceMod['fields']
			});
		}
	}
	if (
		refPayload.added!.length > 0 ||
		refPayload.modified!.length > 0 ||
		refPayload.removed!.length > 0
	) {
		payload.references = refPayload;
	}

	return payload;
}
