/**
 * A role's projects, in the translation layer.
 *
 * Registering the fields in resume-translations.ts is the smallest part of
 * making them translatable: the resolver walks the tree by hand, entity by
 * entity, and `collectTranslatable` builds the row list the auto-translate
 * endpoint answers from — a field missing there is a 404 behind a ✨ button the
 * UI is happily showing. Both are per-entity code, so both are pinned here.
 */

import { describe, expect, it, vi } from 'vitest';
import { fieldsForEntity, isTranslatable, TRANSLATABLE_FIELDS } from '#lib/resume-translations.ts';

// The module imports the db for its ownership queries; none of the tree walking
// below touches it.
vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));

const { applyTranslations, collectTranslatable } = await import('../translations');

/** A resolver over a literal map, keyed the way profile_translations is. */
function translator(overlays: Record<string, string>) {
	return {
		locale: 'nl',
		isBase: false,
		t: (entity: string, id: number | string, field: string, base: string | null) =>
			overlays[`${entity}:${id}:${field}`] ?? base
	};
}

function profileWithProject(project: Record<string, unknown>) {
	return {
		id: 1,
		work_experiences: [
			{
				id: 9,
				name: 'Acme',
				position: 'Engineer',
				work_experience_achievements: [],
				work_experience_projects: [project]
			}
		]
	};
}

const project = {
	id: 4,
	name: 'Payments rewrite',
	url: 'https://acme.example/payments',
	start_date: '2024-01-01',
	description: 'Replaced the payment provider.',
	achievements: [{ id: 7, description: 'Checkout got a second faster.' }]
};

describe('applyTranslations — work experience projects', () => {
	it('overlays name, description and the achievements', () => {
		const profile = profileWithProject({ ...project });
		applyTranslations(
			profile,
			translator({
				'work_experience_project:4:name': 'Herbouw betalingen',
				'work_experience_project:4:description': 'De betaalprovider vervangen.',
				'work_experience_project_achievement:7:description': 'Afrekenen werd een seconde sneller.'
			})
		);

		const p = profile.work_experiences[0].work_experience_projects[0];
		expect(p.name).toBe('Herbouw betalingen');
		expect(p.description).toBe('De betaalprovider vervangen.');
		const [achievement] = p.achievements as { description: string }[];
		expect(achievement.description).toBe('Afrekenen werd een seconde sneller.');
	});

	it('leaves the URL and the dates alone, and falls back per field', () => {
		const profile = profileWithProject({ ...project });
		applyTranslations(
			profile,
			translator({ 'work_experience_project:4:name': 'Herbouw betalingen' })
		);

		const p = profile.work_experiences[0].work_experience_projects[0];
		expect(p.url).toBe('https://acme.example/payments');
		expect(p.start_date).toBe('2024-01-01');
		// Untranslated: the English base survives rather than emptying out.
		expect(p.description).toBe('Replaced the payment provider.');
	});

	it('keeps a URL out of the translatable vocabulary', () => {
		expect(isTranslatable('work_experience_project', 'name')).toBe(true);
		expect(isTranslatable('work_experience_project', 'url')).toBe(false);
		expect(isTranslatable('work_experience_project', 'start_date')).toBe(false);
	});
});

describe('collectTranslatable — work experience projects', () => {
	it('lists the project fields in the role group, labelled by project', () => {
		const groups = collectTranslatable(profileWithProject({ ...project }));
		const rows = groups.find((g) => g.key === 'we-9')?.rows ?? [];
		const projectRows = rows.filter((r) => r.entity === 'work_experience_project');

		expect(projectRows.map((r) => [r.field, r.label, r.multiline])).toEqual([
			['name', 'Payments rewrite — Project name', false],
			['description', 'Payments rewrite — Description', true]
		]);
		expect(projectRows.every((r) => r.id === 4)).toBe(true);
		expect(
			rows
				.filter((r) => r.entity === 'work_experience_project_achievement')
				.map((r) => [r.id, r.label])
		).toEqual([[7, 'Payments rewrite — Achievement 1']]);
	});

	it('lists the role after the name, on one line', () => {
		const groups = collectTranslatable(
			profileWithProject({ ...project, project_role: 'Tech lead' })
		);
		const projectRows = (groups.find((g) => g.key === 'we-9')?.rows ?? []).filter(
			(r) => r.entity === 'work_experience_project'
		);

		expect(projectRows.map((r) => [r.field, r.label, r.multiline])).toEqual([
			['name', 'Payments rewrite — Project name', false],
			['project_role', 'Payments rewrite — Your role', false],
			['description', 'Payments rewrite — Description', true]
		]);
	});

	it('skips empty fields and falls back to a positional label', () => {
		const groups = collectTranslatable(
			profileWithProject({ id: 4, name: '', description: 'Something' })
		);
		const projectRows = (groups.find((g) => g.key === 'we-9')?.rows ?? []).filter(
			(r) => r.entity === 'work_experience_project'
		);

		expect(projectRows.map((r) => [r.field, r.label])).toEqual([
			['description', 'Project 1 — Description']
		]);
	});
});

describe('applyTranslations — languages and location', () => {
	function profileWith(...languages: Record<string, unknown>[]) {
		return { id: 1, location: 'Haarlem, The Netherlands', languages };
	}

	it('localizes a language name from its ISO code without an overlay row', () => {
		const p = profileWith(
			{ id: 112, name: 'English', language_code: 'en' },
			{ id: 111, name: 'Dutch', language_code: 'nl' }
		);
		applyTranslations(p, translator({}));
		expect(p.languages.map((l) => l.name)).toEqual(['Engels', 'Nederlands']);
	});

	it('matches the English name when the row has no code, and leaves the unknown as typed', () => {
		const p = profileWith(
			{ id: 1, name: 'German', language_code: null },
			{ id: 2, name: 'Klingon', language_code: null }
		);
		applyTranslations(p, translator({}));
		expect(p.languages.map((l) => l.name)).toEqual(['Duits', 'Klingon']);
	});

	it('lets an overlay row win over ICU', () => {
		const p = profileWith({ id: 5, name: 'Chinese', language_code: 'zh' });
		applyTranslations(p, translator({ 'language:5:name': 'Mandarijn' }));
		expect(p.languages[0].name).toBe('Mandarijn');
	});

	it('overlays the profile location', () => {
		const p = profileWith();
		applyTranslations(p, translator({ 'profile:1:location': 'Haarlem, Nederland' }));
		expect(p.location).toBe('Haarlem, Nederland');
	});

	it('keeps both in the vocabulary the API accepts', () => {
		expect(isTranslatable('language', 'name')).toBe(true);
		expect(isTranslatable('profile', 'location')).toBe(true);
	});
});

describe('collectTranslatable — languages and location', () => {
	it('lists the location with the profile and each named language on its own', () => {
		const groups = collectTranslatable({
			id: 1,
			location: 'Haarlem, The Netherlands',
			languages: [
				{ id: 112, name: 'English', language_code: 'en' },
				{ id: 3, name: '' }
			]
		});

		expect(groups.find((g) => g.key === 'profile')?.rows).toContainEqual(
			expect.objectContaining({
				entity: 'profile',
				id: 1,
				field: 'location',
				base: 'Haarlem, The Netherlands',
				multiline: false
			})
		);
		expect(groups.find((g) => g.key === 'languages')?.rows).toEqual([
			expect.objectContaining({
				entity: 'language',
				id: 112,
				field: 'name',
				base: 'English',
				label: 'English — Language'
			})
		]);
	});
});

describe('references in the translation layer', () => {
	function profileWith(...refs: Record<string, unknown>[]) {
		return { id: 1, references: refs };
	}

	const eva = {
		id: 13,
		author: 'Eva Bakker',
		author_position: 'Co-founder of Tulip Labs',
		author_email: 'eva@tuliplabs.example',
		author_phone: '+31 6 1234 5678',
		text: 'Alex built our entire platform from the ground up.'
	};

	it('overlays the position and the quote', () => {
		const p = profileWith({ ...eva });
		applyTranslations(
			p,
			translator({
				'reference:13:author_position': 'Medeoprichter van Tulip Labs',
				'reference:13:text': 'Alex heeft ons hele platform vanaf nul gebouwd.'
			})
		);
		expect(p.references[0].author_position).toBe('Medeoprichter van Tulip Labs');
		expect(p.references[0].text).toBe('Alex heeft ons hele platform vanaf nul gebouwd.');
	});

	// A name is a name in every language, and the contact fields are not prose.
	// An overlay on any of them would be a second place for them to drift.
	it('leaves the name and the contact details alone', () => {
		const p = profileWith({ ...eva });
		applyTranslations(
			p,
			translator({
				'reference:13:author': 'Eva de Bakker',
				'reference:13:author_email': 'nee@example.com',
				'reference:13:author_phone': '+31 0 0000 0000'
			})
		);
		expect(p.references[0].author).toBe('Eva Bakker');
		expect(p.references[0].author_email).toBe('eva@tuliplabs.example');
		expect(p.references[0].author_phone).toBe('+31 6 1234 5678');
		expect(isTranslatable('reference', 'author')).toBe(false);
		expect(isTranslatable('reference', 'author_email')).toBe(false);
		expect(isTranslatable('reference', 'author_phone')).toBe(false);
	});

	it('keeps both fields in the vocabulary the API accepts', () => {
		expect(isTranslatable('reference', 'author_position')).toBe(true);
		expect(isTranslatable('reference', 'text')).toBe(true);
	});

	it('gives each referee its own editor group, with the quote as a textarea', () => {
		const groups = collectTranslatable(profileWith({ ...eva }, { id: 14, author: 'Noël' }));

		expect(groups.find((g) => g.key === 'ref-13')).toEqual({
			key: 'ref-13',
			title: 'Reference — Eva Bakker',
			rows: [
				expect.objectContaining({
					field: 'author_position',
					label: 'Position',
					base: 'Co-founder of Tulip Labs',
					multiline: false
				}),
				expect.objectContaining({
					field: 'text',
					label: 'Reference',
					base: eva.text,
					multiline: true
				})
			]
		});
		// Nothing to translate on a referee who is only a name.
		expect(groups.find((g) => g.key === 'ref-14')).toBeUndefined();
	});
});

describe('applyTranslations — the whole vocabulary', () => {
	/** One row of every entity the vocabulary names, each with its own id. */
	const IDS: Record<string, number> = {
		profile: 1,
		work_experience: 2,
		work_experience_achievement: 3,
		work_experience_project: 4,
		tech_skill_category: 5,
		education: 6,
		side_project: 7,
		side_project_achievement: 8,
		reference: 9,
		profile_field_variant: 10,
		language: 11,
		work_experience_project_achievement: 12
	};

	it('overlays every field TRANSLATABLE_FIELDS lists, on the entity it names', () => {
		// The walk is written out entity by entity, so a field added to the
		// vocabulary and not to the walk is accepted by the editor, stored, and
		// never printed. A work location was one hand-written list away from that.
		const nodes: Record<string, Record<string, unknown>> = Object.fromEntries(
			Object.entries(IDS).map(([entity, id]) => [
				entity,
				{
					id,
					...Object.fromEntries(
						fieldsForEntity(entity).map((f) => [f.field, `EN ${entity}.${f.field}`])
					)
				}
			])
		);
		const tree = Object.assign(nodes.profile, {
			work_experiences: [
				Object.assign(nodes.work_experience, {
					work_experience_achievements: [nodes.work_experience_achievement],
					work_experience_projects: [
						Object.assign(nodes.work_experience_project, {
							achievements: [nodes.work_experience_project_achievement]
						})
					]
				})
			],
			tech_skill_categories: [nodes.tech_skill_category],
			educations: [nodes.education],
			side_projects: [
				Object.assign(nodes.side_project, {
					side_project_achievements: [nodes.side_project_achievement]
				})
			],
			references: [nodes.reference],
			field_variants: [nodes.profile_field_variant],
			languages: [nodes.language]
		});

		applyTranslations(
			tree as Parameters<typeof applyTranslations>[0],
			translator(
				Object.fromEntries(
					TRANSLATABLE_FIELDS.map((f) => [
						`${f.entity}:${IDS[f.entity]}:${f.field}`,
						`NL ${f.entity}.${f.field}`
					])
				)
			)
		);

		for (const f of TRANSLATABLE_FIELDS) {
			// An entity missing from IDS is a new one this test has to be taught.
			expect(IDS[f.entity], f.entity).toBeDefined();
			expect(nodes[f.entity][f.field], `${f.entity}.${f.field}`).toBe(`NL ${f.entity}.${f.field}`);
		}
	});
});

describe('collectTranslatable — alternative wordings', () => {
	// Several roles can each have a wording of one name, and the editor lists
	// them in one group: without the employer two rows would read the same.
	it('labels a role’s wording with the field and the employer, as one line', () => {
		const groups = collectTranslatable({
			id: 1,
			work_experiences: [{ id: 9, name: 'Initech', position: 'Lead Engineer' }],
			field_variants: [
				{ id: 5, work_experience_id: null, field: 'summary', label: 'Backend', value: 'Prose.' },
				{
					id: 6,
					work_experience_id: 9,
					field: 'position',
					label: 'Gemeente',
					value: 'Senior Python Engineer'
				}
			]
		});
		const rows = groups.find((g) => g.key === 'field-variants')?.rows ?? [];
		expect(rows.map((r) => [r.id, r.label, r.multiline])).toEqual([
			[5, 'Professional Summary — Backend', true],
			[6, 'Position at Initech — Gemeente', false]
		]);
		expect(rows.every((r) => r.entity === 'profile_field_variant' && r.field === 'value')).toBe(
			true
		);
	});
});
