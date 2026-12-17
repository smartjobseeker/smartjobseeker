/**
 * Tests for an entry's related-link verbs: add one to a role or a project,
 * change one, remove one.
 *
 * What is worth pinning: which of them wait for the applicant, that each
 * refuses what the form refuses, that the approval card names the link from
 * what the request stored, and that every undo puts back what was there.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Link {
	id: number;
	profile: number;
	kind: 'work_experience' | 'work_experience_project' | 'side_project';
	subjectId: number;
	url: string;
	note: string | null;
	sort: number;
}

const state = { links: [] as Link[], nextId: 100 };

vi.mock('#lib/server/profile/related-links.ts', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/server/profile/related-links.ts')>();
	const view = ({ id, url, note }: Link) => ({ id, url, note });
	return {
		...real,
		linksFor: (kind: string, id: number) =>
			Promise.resolve(state.links.filter((l) => l.kind === kind && l.subjectId === id).map(view)),
		readOwnedLink: (profileId: number, id: number) =>
			Promise.resolve(state.links.find((l) => l.id === id && l.profile === profileId) ?? null),
		addLink: (profileId: number, kind: Link['kind'], subjectId: number, input: Link) => {
			const link = { ...input, id: state.nextId++, profile: profileId, kind, subjectId, sort: 9 };
			state.links.push(link);
			return Promise.resolve(view(link));
		},
		restoreLink: (profileId: number, kind: Link['kind'], subjectId: number, input: Link) => {
			const link = { ...input, id: state.nextId++, profile: profileId, kind, subjectId };
			state.links.push(link);
			return Promise.resolve(view(link));
		},
		updateLink: (_kind: string, _id: number, linkId: number, input: Link) => {
			const link = state.links.find((l) => l.id === linkId);
			if (link) Object.assign(link, { url: input.url, note: input.note });
			return Promise.resolve(link ? view(link) : null);
		},
		deleteLink: (_kind: string, _id: number, linkId: number) => {
			const before = state.links.length;
			state.links = state.links.filter((l) => l.id !== linkId);
			return Promise.resolve(state.links.length < before);
		}
	};
});

vi.mock('#lib/server/profile/write.ts', () => ({
	readOwnedRow: (_name: string, actor: { profileId: number }, id: number) =>
		Promise.resolve(
			actor.profileId === 12 && id === 5 ? { id: 5, position: 'Lead developer' } : null
		)
}));

const { RELATED_LINK_CAPABILITIES, relatedLinkAlwaysAsks } =
	await import('../related-link-capabilities');
const { tierForWrite } = await import('#lib/server/mcp/tiers.ts');

const ACTOR = { profileId: 12, isStaff: false };
const ROLE = { id: 5, label: 'Lead developer', path: '/profile/work-experience/5' };
const add = RELATED_LINK_CAPABILITIES.add_work_experience_related_link;
const edit = RELATED_LINK_CAPABILITIES.edit_related_link;
const remove = RELATED_LINK_CAPABILITIES.delete_related_link;

beforeEach(() => {
	state.links = [
		{
			id: 71,
			profile: 12,
			kind: 'work_experience',
			subjectId: 5,
			url: 'https://example.com/agency',
			note: 'The agency behind it',
			sort: 0
		},
		{
			id: 72,
			profile: 12,
			kind: 'work_experience',
			subjectId: 5,
			url: 'https://example.com/press',
			note: null,
			sort: 1
		}
	];
	state.nextId = 100;
});

const tier = (
	capability: 'edit_related_link' | 'delete_related_link',
	fields: object,
	current: object
) =>
	tierForWrite({
		capability,
		fields: fields as Record<string, unknown>,
		current: current as Record<string, unknown>,
		recentDirectWrites: 0
	}).tier;

describe('which verbs wait for the applicant', () => {
	it('promises approval in the title for a remove only', () => {
		expect(relatedLinkAlwaysAsks('delete_related_link')).toBe(true);
		expect(relatedLinkAlwaysAsks('edit_related_link')).toBe(false);
		expect(relatedLinkAlwaysAsks('add_side_project_related_link')).toBe(false);
	});

	it('asks before a remove, an address change or a note rewrite, not before a first note', async () => {
		const target = { id: 71, label: 'x' };
		const noted = await edit.current(target, ACTOR);
		expect(tier('delete_related_link', {}, noted)).toBe(2);
		expect(tier('edit_related_link', { 'related_link.url': 'https://x.test' }, noted)).toBe(2);
		expect(tier('edit_related_link', { 'related_link.note': 'Other' }, noted)).toBe(2);

		const bare = await edit.current({ id: 72, label: 'x' }, ACTOR);
		expect(tier('edit_related_link', { 'related_link.note': 'Coverage' }, bare)).toBe(1);
	});
});

describe('add', () => {
	it('refuses what the form refuses, and a link the entry has', async () => {
		const current = await add.current(ROLE, ACTOR);
		expect(add.validate({ 'work_experience.link_url': 'javascript:alert(1)' }, current).ok).toBe(
			false
		);
		expect(
			add.validate(
				{
					'work_experience.link_url': 'https://x.test',
					'work_experience.link_note': 'x'.repeat(501)
				},
				current
			).ok
		).toBe(false);
		expect(
			add.validate({ 'work_experience.link_url': 'https://example.com/agency' }, current).ok
		).toBe(false);
		expect(add.validate({ 'work_experience.link_url': 'example.org' }, current).ok).toBe(true);
	});

	it('adds at the end with https:// on a bare host, and its undo takes it off', async () => {
		const fields = {
			'work_experience.link_url': 'example.org',
			'work_experience.link_note': 'Talk'
		};
		const made = await add.apply(ROLE, fields, {}, ACTOR);
		expect(made).toMatchObject({ id: 100, label: 'https://example.org', path: ROLE.path });
		expect(state.links.find((l) => l.id === 100)).toMatchObject({ note: 'Talk', subjectId: 5 });

		const previous = await add.beforeImage!(ROLE, {}, ACTOR, fields);
		expect(add.describeChanges!(fields, previous)[0]).toMatchObject({
			from: '—',
			to: 'example.org (Talk)'
		});

		await add.revert!(made as { id: number; label: string }, previous, ACTOR);
		expect(state.links.map((l) => l.id)).toEqual([71, 72]);
	});
});

describe('edit', () => {
	it('refuses a cleared address and points at the delete', async () => {
		const current = await edit.current({ id: 71, label: 'x' }, ACTOR);
		const result = edit.validate({ 'related_link.url': null }, current);
		expect(result).toMatchObject({ ok: false });
		expect((result as { error: string }).error).toContain('delete_related_link');
	});

	it('changes only what was sent, names the entry on the card, and undoes', async () => {
		const target = { id: 71, label: 'x' };
		const current = await edit.current(target, ACTOR);
		const fields = { 'related_link.note': 'The agency that built the app' };
		const previous = await edit.beforeImage!(target, current, ACTOR, fields);

		expect(edit.describeChanges!(fields, previous)[0]).toMatchObject({
			label: 'Related link on Lead developer',
			from: 'https://example.com/agency (The agency behind it)',
			to: 'https://example.com/agency (The agency that built the app)'
		});

		await edit.apply(target, fields, current, ACTOR);
		expect(state.links[0]).toMatchObject({
			url: 'https://example.com/agency',
			note: 'The agency that built the app'
		});

		await edit.revert!(target, previous, ACTOR);
		expect(state.links[0].note).toBe('The agency behind it');
	});
});

describe('remove', () => {
	it('takes it off, and its undo puts it back in its place', async () => {
		const target = { id: 71, label: 'x' };
		const current = await remove.current(target, ACTOR);
		expect(remove.validate({}, current).ok).toBe(true);
		const previous = await remove.beforeImage!(target, current, ACTOR, {});

		expect(remove.describeChanges!({}, previous)[0]).toMatchObject({
			from: 'https://example.com/agency (The agency behind it)',
			to: '—'
		});

		await remove.apply(target, {}, current, ACTOR);
		expect(state.links.map((l) => l.id)).toEqual([72]);

		await remove.revert!(target, previous, ACTOR);
		expect(state.links.find((l) => l.url === 'https://example.com/agency')).toMatchObject({
			sort: 0,
			subjectId: 5,
			note: 'The agency behind it'
		});
	});

	it('will not put a link back on an entry that is not theirs any more', async () => {
		const target = { id: 71, label: 'x' };
		const current = await remove.current(target, ACTOR);
		const previous = await remove.beforeImage!(target, current, ACTOR, {});
		await remove.apply(target, {}, current, ACTOR);

		await expect(
			remove.revert!(target, previous, { profileId: 99, isStaff: false })
		).rejects.toThrow('gone');
	});

	it('refuses a link that is not theirs', async () => {
		expect(await remove.authorize({ id: 71, label: 'x' }, { profileId: 99, isStaff: false })).toBe(
			false
		);
	});
});
