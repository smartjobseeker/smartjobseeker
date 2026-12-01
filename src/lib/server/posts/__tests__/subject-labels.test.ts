import { describe, expect, it } from 'vitest';
import { labelFor, subjectKeyFor, subjectLabels } from '../subject-labels';

const tree = {
	profile_versions: [],
	work_experiences: [
		{
			id: 1,
			position: 'Engineer',
			name: 'Acme Corp',
			work_experience_projects: [{ id: 10, name: 'Payments migration' }]
		}
	],
	side_projects: [{ id: 20, name: 'Home NAS' }]
};

describe('subjectLabels', () => {
	it('names the roles and projects the tree shows', () => {
		expect(subjectLabels(tree, null)).toEqual({
			'role:1': 'Engineer at Acme Corp',
			'role_project:10': 'Payments migration',
			'side_project:20': 'Home NAS'
		});
	});

	it('names nothing the tree leaves out', () => {
		// A role the site does not show (hidden, or off the public half) is not in
		// the tree, so a post about it gets no label rather than the row's name.
		expect(subjectLabels({ ...tree, work_experiences: [] }, null)).toEqual({
			'side_project:20': 'Home NAS'
		});
	});
});

describe('labelFor', () => {
	const labels = subjectLabels(tree, null);
	const none = {
		work_experience_project_id: null,
		side_project_id: null,
		work_experience_id: null
	};

	it('prefers the most specific subject', () => {
		expect(
			labelFor({ ...none, work_experience_id: 1, work_experience_project_id: 10 }, labels)
		).toBe('Payments migration');
	});

	it('gives nothing for a subject the site does not show', () => {
		expect(labelFor({ ...none, work_experience_id: 99 }, labels)).toBeNull();
		expect(labelFor(none, labels)).toBeNull();
	});
});

describe('subjectKeyFor', () => {
	const labels = subjectLabels(tree, null);
	const none = {
		work_experience_project_id: null,
		side_project_id: null,
		work_experience_id: null
	};

	it('keys the subject labelFor names', () => {
		expect(
			subjectKeyFor({ ...none, work_experience_id: 1, work_experience_project_id: 10 }, labels)
		).toBe('role_project:10');
		expect(subjectKeyFor({ ...none, side_project_id: 20 }, labels)).toBe('side_project:20');
	});

	it('falls back to the role when the site does not show the project', () => {
		expect(
			subjectKeyFor({ ...none, work_experience_id: 1, work_experience_project_id: 99 }, labels)
		).toBe('role:1');
	});

	it('gives nothing for a subject the site does not show', () => {
		expect(subjectKeyFor({ ...none, side_project_id: 99 }, labels)).toBeNull();
	});
});
