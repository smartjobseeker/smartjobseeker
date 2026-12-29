import { describe, expect, it } from 'vitest';
import { diffResumeData } from './resume-diff';
import { asOtherProfiles } from './other-profiles';
import type { Certificate, ResumeData, SideProject } from '#lib/server/resume/types.ts';

const withCertificates = (certificates: Certificate[]): ResumeData => ({
	basics: { name: 'Alex Morgan' },
	certificates
});

const cka: Certificate = {
	name: 'CKA',
	issuer: 'CNCF',
	date: '2024-03-01',
	expiryDate: '2026-03-01',
	credentialId: 'LF-123',
	skills: ['Kubernetes', 'Helm']
};

describe('diffResumeData — certificates', () => {
	it('offers skills the incoming file adds, and pre-ticks none it would remove', () => {
		const diff = diffResumeData(
			withCertificates([cka]),
			withCertificates([{ ...cka, skills: ['Kubernetes', 'etcd'] }])
		);
		const [item] = diff.certificates;
		expect(item.type).toBe('modified');
		expect(item.nestedDiffs).toEqual([
			{
				field: 'skills',
				label: 'Skills',
				added: ['etcd'],
				removed: ['Helm'],
				addedEnabled: [true],
				removedEnabled: [false]
			}
		]);
	});

	it('reads a source that never mentions expiry, credential ID or skills as silent, not as clearing them', () => {
		// A CV, or a JSON Resume file: neither has anywhere to say these.
		const diff = diffResumeData(
			withCertificates([cka]),
			withCertificates([{ name: 'CKA', issuer: 'CNCF', date: '2024-03-01' }])
		);
		expect(diff.certificates[0].type).toBe('unchanged');
	});

	it('diffs an expiry date and a credential ID the source does carry', () => {
		const diff = diffResumeData(
			withCertificates([cka]),
			withCertificates([{ ...cka, expiryDate: '2028-03-01', credentialId: 'LF-456' }])
		);
		const changed = diff.certificates[0].fieldDiffs?.filter((d) => d.changed).map((d) => d.field);
		expect(changed).toEqual(['expiryDate', 'credentialId']);
	});
});

describe('diffResumeData — a side project’s role', () => {
	const withProjects = (projects: SideProject[]): ResumeData => ({
		basics: { name: 'Alex Morgan' },
		projects
	});
	const django: SideProject = { name: 'Django', role: 'Contributor', summary: 'Fixes.' };

	it('offers the role a source states', () => {
		const diff = diffResumeData(
			withProjects([django]),
			withProjects([{ ...django, role: 'Maintainer' }])
		);
		const changed = diff.projects[0].fieldDiffs?.filter((d) => d.changed);
		expect(changed?.map((d) => [d.field, d.current, d.incoming])).toEqual([
			['role', 'Contributor', 'Maintainer']
		]);
	});

	it('reads a source that gives no role, or a null one, as silent rather than clearing it', () => {
		// The parser returns null for a project whose CV says nothing about it.
		const silent = { name: 'Django', summary: 'Fixes.' };
		expect(diffResumeData(withProjects([django]), withProjects([silent])).projects[0].type).toBe(
			'unchanged'
		);
		expect(
			diffResumeData(
				withProjects([django]),
				withProjects([{ ...silent, role: null as unknown as string }])
			).projects[0].type
		).toBe('unchanged');
	});
});

describe('diffResumeData — a role’s work mode', () => {
	const withWork = (work: NonNullable<ResumeData['work']>): ResumeData => ({
		basics: { name: 'Alex Morgan' },
		work
	});
	const acme = { name: 'Acme', position: 'Engineer', location: 'Austin, US' };

	it('offers the mode a source states', () => {
		const diff = diffResumeData(withWork([acme]), withWork([{ ...acme, workMode: 'remote' }]));
		const changed = diff.work[0].fieldDiffs?.filter((d) => d.changed);
		expect(changed?.map((d) => [d.field, d.current, d.incoming])).toEqual([
			['workMode', undefined, 'remote']
		]);
	});

	it('reads a source that says nothing about it as silent rather than clearing it', () => {
		// A CV whose location gives a place only: it is not saying "on-site".
		const diff = diffResumeData(withWork([{ ...acme, workMode: 'remote' }]), withWork([acme]));
		expect(diff.work[0].type).toBe('unchanged');
	});
});

describe('diffResumeData — other profiles', () => {
	const [gitlab, npm] = asOtherProfiles([
		{ name: 'GitLab', url: 'https://gitlab.com/alex' },
		{ name: 'npm', url: 'https://www.npmjs.com/~alex' }
	]);
	const field = (current: (typeof npm)[] | undefined, incoming: (typeof npm)[] | undefined) =>
		diffResumeData(
			{ basics: { name: 'Alex Morgan', otherProfiles: current } },
			{ basics: { name: 'Alex Morgan', otherProfiles: incoming } }
		).basics.find((f) => f.field === 'otherProfiles');

	it('adds what the source has and keeps what it does not mention', () => {
		expect(field([gitlab], [npm])).toMatchObject({
			changed: true,
			incoming: 'GitLab: https://gitlab.com/alex\nnpm: https://www.npmjs.com/~alex'
		});
	});

	it('is no change when the source has none, or the same ones', () => {
		expect(field([gitlab], undefined)?.changed).toBe(false);
		expect(
			field([gitlab], [{ ...gitlab, name: 'gitlab', url: 'http://gitlab.com/alex/' }])?.changed
		).toBe(false);
	});
});
