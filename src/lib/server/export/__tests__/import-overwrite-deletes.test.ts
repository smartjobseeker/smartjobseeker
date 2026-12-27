/**
 * An overwrite import must only delete what its payload can put back.
 *
 * Two instances of that rule were broken, both silent, both found on a live
 * database rather than by anything in this suite. The first was
 * `salary_expectations`: the April 2026 salary overhaul stopped writing that
 * table's payload but left the *delete* in `deleteProfileChildren`, so every
 * overwrite import wiped 50 rows and put nothing back. That table was retired
 * on 2026-09-22, which is why its cases are gone from this file; the rule it
 * taught is what the remaining ones check.
 *
 * With the DB mocked this asserts which tables the importer *asks* to delete and
 * insert, not what Postgres does. That is the right level here: the bug was a
 * delete with no matching write, which is visible in exactly those calls.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Tables named in a delete()/insert(), in call order. */
const deleted: string[] = [];
/** What a select finds in a table, until something is deleted from it. */
const stored: Record<string, Record<string, unknown>[]> = {};
const updated: Record<string, unknown>[] = [];
/** The condition each delete of `profile_versions` had. */
const versionsDeleted: string[] = [];
const inserted: { table: string; values: Record<string, unknown> }[] = [];
/** What the certificate-file helpers were asked, and when, relative to the deletes. */
const certificateFileCalls: string[] = [];

const TABLES = [
	'profiles',
	'highlights',
	'education',
	'languages',
	'profile_field_variants',
	'references',
	'certificates',
	'project_stories',
	'cheat_sheets',
	'posts',
	'tech_skill_categories',
	'tech_skills',
	'tech_skill_types',
	'work_experiences',
	'work_experience_achievements',
	'work_experience_technologies',
	'work_experience_projects',
	'work_experience_project_technologies',
	'side_projects',
	'side_project_achievements',
	'side_project_technologies',
	'profile_versions',
	'profile_version_extensions',
	'profile_tokens',
	'profile_version_overrides',
	'profile_version_skill_words',
	'profile_field_variant_templates',
	'profile_document_projects',
	'applications',
	'application_letters',
	'application_questions',
	'jobs',
	'people'
] as const;

/** A table stands in as a marker whose columns are markers too. */
function tableMarker(name: string) {
	return new Proxy(
		{ __table: name },
		{
			get: (_t, prop) => (prop === '__table' ? name : { __column: `${name}.${String(prop)}` })
		}
	);
}

vi.mock('#lib/server/db/schema.ts', () => {
	const schema: Record<string, unknown> = {};
	for (const t of TABLES) schema[t] = tableMarker(t);
	return schema;
});

vi.mock('drizzle-orm', () => ({
	eq: (a: unknown, b: unknown) => ({ op: 'eq', a, b }),
	and: (...args: unknown[]) => ({ op: 'and', args }),
	ne: (a: unknown, b: unknown) => ({ op: 'ne', a, b }),
	asc: (a: unknown) => a,
	inArray: (a: unknown, b: unknown) => ({ op: 'inArray', a, b }),
	isNull: (a: unknown) => ({ op: 'isNull', a }),
	isNotNull: (a: unknown) => ({ op: 'isNotNull', a }),
	sql: Object.assign(() => ({ op: 'sql' }), { raw: () => ({ op: 'sql' }) })
}));

/** How many deletes had been asked for when the versions were held, and what the budget was asked. */
const held: number[] = [];
const budgetAsked: unknown[][] = [];
let budgetFull = false;
/** Off for a new profile, whose slug has to be free. */
let profileFound = true;
vi.mock('#lib/server/profile/anonymity.ts', async (original) => ({
	...(await original<typeof import('#lib/server/profile/anonymity.ts')>()),
	holdVersions: async (...args: unknown[]) => {
		expect(args).toEqual([1, 'update']);
		held.push(deleted.length);
	}
}));
vi.mock('#lib/server/billing/require-storage-quota.ts', () => ({
	requireStorageQuota: async (...args: unknown[]) => {
		budgetAsked.push([...args, [...cleared], certificateFileCalls.at(-1)]);
		if (budgetFull) throw new Error('Storage limit reached');
	}
}));
const documentsAsked: unknown[][] = [];
vi.mock('#lib/server/billing/require-document-quota.ts', () => ({
	requireDocumentQuota: async (...args: unknown[]) => void documentsAsked.push(args)
}));
vi.mock('../import-media-library', async (original) => ({
	...(await original<typeof import('../import-media-library')>()),
	deleteProfileMediaLibrary: async () => void cleared.push('library'),
	importMediaLibrary: async (...args: unknown[]) => {
		expect(args[3]).toEqual({ allOrNothing: true });
		cleared.push('restored');
		return { items: new Map(), renditions: new Map(), itemTemplates: new Map() };
	}
}));

/** Whose PDFs were looked through for a name, and whether the versions were back by then. */
const namedPdfsRemoved: { profileId: number; versions: number }[] = [];
vi.mock('#lib/server/profile/stored-version-pdfs.ts', () => ({
	removeNamedPdfs: (profileId: number) => {
		const versions = inserted.filter((i) => i.table === 'profile_versions').length;
		namedPdfsRemoved.push({ profileId, versions });
		return Promise.resolve();
	}
}));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: () => Promise.resolve()
}));
/** What was cleared through a helper of its own rather than a delete here. */
const cleared: string[] = [];
vi.mock('../import-documents', () => ({
	deleteProfileDocuments: () => {
		cleared.push('documents');
		return Promise.resolve();
	},
	documentTextBytes: () => 30,
	// The real shape, which an imported role writes its new id into.
	emptyCreatedProjectIds: () => ({
		workExperienceIdByIndex: [],
		workExperienceProjectIdByIndex: new Map(),
		sideProjectIdByIndex: []
	}),
	importDocuments: () => Promise.resolve(0)
}));
vi.mock('../import-translations', () => ({
	deleteProfileTranslations: () => Promise.resolve(),
	emptyCreatedTranslationIds: () => ({
		workExperienceIdByIndex: [],
		workExperienceAchievementIdByIndex: new Map(),
		sideProjectIdByIndex: [],
		sideProjectAchievementIdByIndex: new Map(),
		educationIdByIndex: [],
		techSkillCategoryIdByIndex: [],
		languageIdByIndex: [],
		referenceIdByIndex: [],
		fieldVariantIdByIndex: []
	}),
	importTranslations: () => Promise.resolve(0)
}));
// The payload carries no certificate files, so an overwrite reads them off the
// rows it is about to delete and hands them back once the payload's rows exist.
vi.mock('#lib/server/profile/certificate-file.ts', () => ({
	certificateFilesByName: (profileId: number) => {
		const when = deleted.includes('certificates') ? 'after' : 'before';
		certificateFileCalls.push(`read ${profileId} ${when} the delete`);
		return Promise.resolve(new Map([['cka', ['file-1']]]));
	},
	restoreCertificateFiles: (profileId: number, byName: Map<string, string[]>) => {
		certificateFileCalls.push(`restore ${profileId} ${[...byName.keys()].join(',')}`);
		return Promise.resolve();
	}
}));
vi.mock('../import-templates', () => ({
	deleteProfilePresentationTemplates: () => {
		cleared.push('templates');
		return Promise.resolve();
	},
	importResumeTemplates: () => Promise.resolve({ imported: 1, templateIds: new Map() })
}));
// What is filed under an application has a test of its own
// (account-work-round-trip.test.ts); the payloads here carry none.
vi.mock('../import-account-work', () => ({
	importApplication: () => Promise.resolve(1),
	importTextHistory: () => Promise.resolve()
}));

/** Awaitable query builder: every step returns itself, awaiting yields `result`. */
function chain(result: unknown) {
	const obj: Record<string, unknown> = {};
	const self = () => obj;
	Object.assign(obj, {
		from: self,
		innerJoin: self,
		orderBy: self,
		where: self,
		set: self,
		returning: () => Promise.resolve(result),
		then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
			Promise.resolve(result).then(res, rej)
	});
	return obj;
}

vi.mock('#lib/server/db/index.ts', () => {
	const query: Record<string, unknown> = {};
	for (const t of TABLES) {
		query[t] = {
			findFirst: () =>
				Promise.resolve(
					t === 'profiles' && profileFound ? { id: 1, name: 'Existing', user_id: 'u1' } : undefined
				),
			// One existing application, so the per-application deletes of letters
			// and answers actually fire and can be asserted on.
			findMany: () => Promise.resolve(t === 'applications' ? [{ id: 42 }] : [])
		};
	}
	return {
		inDirectTransaction: (work: () => unknown) => work(),
		dbDirect: {
			query,
			execute: () => Promise.resolve(),
			delete: (t: { __table: string }) => {
				deleted.push(t.__table);
				delete stored[t.__table];
				const done = chain([]);
				// Which rows, where a table is not cleared whole.
				done.where = (condition: unknown) => {
					if (t.__table === 'profile_versions') versionsDeleted.push(JSON.stringify(condition));
					return done;
				};
				return done;
			},
			select: () => ({ from: (t: { __table: string }) => chain(stored[t.__table] ?? []) }),
			insert: (t: { __table: string }) => ({
				values: (values: Record<string, unknown>) => {
					inserted.push({ table: t.__table, values });
					return chain([{ id: 1 }]);
				}
			}),
			update: () => ({
				set: (values: Record<string, unknown>) => {
					updated.push(values);
					return chain([]);
				}
			})
		}
	};
});

const { importExportData } = await import('../import-data');

/** The smallest payload that reaches the full-account import path. */
function fullExport(extra: Record<string, unknown> = {}) {
	return exportPayload('full', extra);
}

/** The same, at profile scope — carries no stories, cheat sheets or applications. */
function profileExport(extra: Record<string, unknown> = {}) {
	return exportPayload('profile', extra);
}

function exportPayload(scope: 'profile' | 'full', extra: Record<string, unknown> = {}) {
	return {
		version: '2.0',
		exported_at: '2026-08-23T00:00:00.000Z',
		scope,
		profile: {
			name: 'Test',
			highlights: [],
			tech_skill_categories: [],
			work_experiences: [],
			side_projects: [],
			educations: [],
			languages: [],
			references: [],
			certificates: [],
			profile_versions: []
		},
		project_stories: [],
		cheat_sheets: [],
		applications: [],
		...extra
	} as never;
}

describe('overwrite import at profile scope', () => {
	beforeEach(() => {
		deleted.length = 0;
		inserted.length = 0;
		certificateFileCalls.length = 0;
		versionsDeleted.length = 0;
		updated.length = 0;
		for (const table of Object.keys(stored)) delete stored[table];
		cleared.length = 0;
		namedPdfsRemoved.length = 0;
		held.length = 0;
		budgetAsked.length = 0;
		documentsAsked.length = 0;
		budgetFull = false;
		profileFound = true;
	});

	// Held after a delete, a PDF being stored and the import wait on each other.
	it('holds the versions before it deletes anything', async () => {
		await importExportData(profileExport(), 'u1', { overwriteProfileId: 1 });
		expect(held).toEqual([0]);
		expect(deleted.length).toBeGreaterThan(0);
	});

	describe('with a media library', () => {
		const replace = (storedBytes?: number) =>
			importExportData(
				profileExport({ media_library: { items: [], renditions: [], presets: [] } }),
				'u1',
				{ overwriteProfileId: 1, libraryFiles: new Map(), storedBytes }
			);

		// The certificates' files count too, and are nobody's until they are back.
		it('asks whether the files fit once what stays is all that is there', async () => {
			await replace(80);
			expect(budgetAsked).toEqual([['u1', 80, ['library'], 'restore 1 cka']]);
			expect(cleared).toEqual(['library', 'restored']);
		});

		it('stops before it stores one when they do not', async () => {
			budgetFull = true;
			await expect(replace(80)).rejects.toThrow('Storage limit reached');
			expect(cleared).not.toContain('restored');
		});

		it('asks for a new profile too, and for its documents against theirs', async () => {
			profileFound = false;
			await importExportData(profileExport({ documents: [{}, {}] }), 'u1', {
				documentTexts: new Map(),
				storedBytes: 80
			});
			expect(budgetAsked.map(([user, bytes]) => [user, bytes])).toEqual([['u1', 80]]);
			expect(documentsAsked).toEqual([['u1', 60, 2]]);
		});

		it('refuses a library with more pictures or sizes than anyone has', async () => {
			const bring = (library: object) =>
				importExportData(
					profileExport({ media_library: { items: [], renditions: [], presets: [], ...library } }),
					'u1',
					{ overwriteProfileId: 1, libraryFiles: new Map(), storedBytes: 0 }
				);
			const many = (n: number) => Array.from({ length: n }, () => ({}));
			await expect(bring({ renditions: many(1001) })).rejects.toThrow(/1001 cut pictures/);
			await expect(bring({ presets: many(201) })).rejects.toThrow(/201 picture sizes/);
			// Before anything is deleted.
			expect(deleted).toEqual([]);
			await bring({ renditions: many(1000), presets: many(200) });
			expect(cleared).toContain('restored');
		});

		// The demo and the seed scripts copy a profile: nobody is spending a plan.
		it('asks nothing when no count is given', async () => {
			profileFound = false;
			await importExportData(profileExport({ documents: [{}] }), 'u1', {
				documentTexts: new Map()
			});
			expect([budgetAsked, documentsAsked]).toEqual([[], []]);
		});
	});

	// The stored PDFs stay, by slug, and the version that has it now may be anonymous.
	it('takes down the PDFs that name the owner of a version that is anonymous now', async () => {
		const payload = profileExport() as unknown as { profile: { profile_versions: unknown[] } };
		payload.profile.profile_versions = [{ slug: 'full-stack', toggles: ['anonymous'] }];
		await importExportData(payload as never, 'u1', { overwriteProfileId: 1 });
		expect(namedPdfsRemoved).toEqual([{ profileId: 1, versions: 1 }]);
	});

	it('keeps the certificate files its payload cannot carry', async () => {
		await importExportData(profileExport(), 'u1', { overwriteProfileId: 1 });

		// Read while the rows still hold them, handed back after the import.
		expect(certificateFileCalls).toEqual(['read 1 before the delete', 'restore 1 cka']);
	});

	it('does not touch what only a full-account payload can restore', async () => {
		await importExportData(profileExport(), 'u1', { overwriteProfileId: 1 });

		expect(deleted).not.toContain('applications');
		expect(deleted).not.toContain('application_letters');
		expect(deleted).not.toContain('application_questions');
		expect(deleted).not.toContain('project_stories');
		expect(deleted).not.toContain('cheat_sheets');
		expect(deleted).not.toContain('posts');
	});

	it('still replaces the CV content it does carry', async () => {
		await importExportData(profileExport(), 'u1', { overwriteProfileId: 1 });

		expect(deleted).toEqual(
			expect.arrayContaining([
				'highlights',
				'education',
				'languages',
				// Alternative wordings are replaced with the rest of the CV content.
				// They are keyed by profile id and their translations hang off their
				// row ids, so leaving them would strand overlays on ids the import is
				// about to reissue.
				'profile_field_variants',
				'certificates',
				'work_experiences',
				'side_projects',
				'profile_versions'
			])
		);
	});

	it('clears those tables when the payload is full-account', async () => {
		await importExportData(fullExport({ posts: [] }), 'u1', { overwriteProfileId: 1 });

		expect(deleted).toEqual(
			expect.arrayContaining(['applications', 'people', 'project_stories', 'cheat_sheets', 'posts'])
		);
		// Their versions go with them.
		expect(versionsDeleted[0]).not.toContain('isNull');
	});

	it('keeps the posts when the payload is from before there were any', async () => {
		await importExportData(fullExport(), 'u1', { overwriteProfileId: 1 });

		expect(deleted).toContain('project_stories');
		expect(deleted).not.toContain('posts');
	});

	it('leaves the versions made for an application', async () => {
		await importExportData(profileExport(), 'u1', { overwriteProfileId: 1 });

		expect(versionsDeleted).toHaveLength(1);
		expect(versionsDeleted[0]).toContain('"op":"isNull"');
	});

	it('closes them to everyone else, and keeps a nameless one nameless', async () => {
		// Nameless through the library version it builds on, which is replaced.
		stored.profile_versions = [
			{ id: 7, slug: 'for-a-job', applicationId: 42, toggles: ['compact'] },
			{ id: 5, slug: 'nameless', applicationId: null, toggles: ['anonymous'] }
		];
		stored.profile_version_extensions = [{ extender_id: 7, extended_id: 5 }];

		await importExportData(profileExport(), 'u1', { overwriteProfileId: 1 });

		expect(deleted).toContain('profile_tokens');
		expect(updated).toContainEqual({ public_resume_version_id: null });
		expect(updated).toContainEqual({ public_cv_version_id: null });
		expect(updated).toContainEqual({ toggles: ['compact', 'anonymous'] });
	});

	it('clears documents and templates only for an archive that has them', async () => {
		await importExportData(profileExport(), 'u1', { overwriteProfileId: 1 });
		expect(cleared).toEqual([]);

		// A manifest without the texts, as a bare JSON export has, restores none.
		const carries = { documents: [{}], resume_templates: [{}] };
		await importExportData(profileExport(carries), 'u1', { overwriteProfileId: 1 });
		expect(cleared).toEqual(['templates']);

		cleared.length = 0;
		await importExportData(profileExport(carries), 'u1', {
			overwriteProfileId: 1,
			documentTexts: new Map()
		});
		expect(cleared).toEqual(['documents', 'templates']);
	});
});

/**
 * Not a delete rule, but this file's harness is the one that sees what an
 * import writes. A role's headline and company blurb were in no export and
 * were written empty by every import (and every demo copy) until 2026-11-03.
 */
describe('a role, restored', () => {
	beforeEach(() => {
		deleted.length = 0;
		inserted.length = 0;
	});

	it('keeps its headline, company blurb, place and work mode', async () => {
		const payload = profileExport() as unknown as {
			profile: { work_experiences: Record<string, unknown>[] };
		};
		payload.profile.work_experiences = [
			{
				name: 'Acme',
				position: 'Code Reviewer',
				location: 'Austin, US',
				work_mode: 'remote',
				headline: 'Reviews code changes judged by senior engineers',
				description: 'A code review firm.',
				achievements: [],
				technologies: [],
				projects: []
			}
		];
		await importExportData(payload as never, 'u1', { overwriteProfileId: 1 });

		expect(inserted.find((row) => row.table === 'work_experiences')?.values).toMatchObject({
			location: 'Austin, US',
			work_mode: 'remote',
			headline: 'Reviews code changes judged by senior engineers',
			description: 'A code review firm.'
		});
	});

	it('restores a payload from before them with the two left empty', async () => {
		const payload = profileExport() as unknown as {
			profile: { work_experiences: Record<string, unknown>[] };
		};
		payload.profile.work_experiences = [
			{ name: 'Acme', position: 'Code Reviewer', achievements: [], technologies: [], projects: [] }
		];
		await importExportData(payload as never, 'u1', { overwriteProfileId: 1 });

		expect(inserted.find((row) => row.table === 'work_experiences')?.values).toMatchObject({
			headline: null,
			description: '',
			work_mode: null
		});
	});
});
