/**
 * Tests for where the changes feed sends each change.
 *
 * Every request and every entry names what it was about, and the name links to
 * where that thing is. What these pin down is the part a reader would get
 * wrong: a target's id does not always name a row. A reorder's is the profile,
 * and so is an add's until it happens; once logged, the add names the row it
 * made. Reading the id as a row regardless would send a pending add to
 * whichever of their rows happens to share its number with their profile.
 *
 * The collaborators are mocked at the module boundary. `row-page.test.ts`
 * covers where a row opens; the section registry is the real one, because it
 * decides which capabilities are profile ones.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = {
	pending: [] as Record<string, unknown>[],
	entries: [] as Record<string, unknown>[],
	/** Each row `rowPagePath` was asked about, as `section id`. */
	rowReads: [] as string[],
	rowPages: new Map<string, string>(),
	/**
	 * What `requestStanding` answers, by target id: why approving the request
	 * would be refused, and the fields it would write where those differ from
	 * the ones it was asked with. A request not listed here stands.
	 */
	standing: new Map<
		number,
		{ refusal?: { error: string; moved: string[] }; fields?: Record<string, unknown> }
	>(),
	/** What `readReplaced` answers. */
	drafts: new Map<number, number[]>()
};

vi.mock('../../../profile/utils', () => ({ getSelectedProfileId: vi.fn() }));
// The card's changes are the fields it was handed, one line each, so a test can
// see which fields the page drew it from.
vi.mock('#lib/server/ai-chat/capabilities.ts', () => ({
	CAPABILITIES: {
		add_letter_version: {
			approvalNote: (previous: Record<string, unknown>) =>
				'letter_content' in previous ? 'Approving makes this the letter.' : 'It only adds it.'
		}
	},
	describeProposalChanges: (_capability: string, fields: Record<string, unknown>) =>
		Object.entries(fields).map(([field, value]) => ({
			field,
			label: field,
			from: '—',
			to: String(value)
		}))
}));
vi.mock('#lib/server/ai-chat/edit-log.ts', () => ({
	readEditLog: () => Promise.resolve(state.entries),
	describeLoggedChange: () => [],
	revertEdit: vi.fn()
}));
vi.mock('#lib/server/mcp/requests.ts', () => ({
	readRequests: () => Promise.resolve(state.pending),
	requestIdsByEdit: () => Promise.resolve(new Map()),
	readReplaced: () => Promise.resolve(state.drafts),
	requestStanding: (request: { target: { id: number }; fields: Record<string, unknown> }) => {
		const answer = state.standing.get(request.target.id);
		return Promise.resolve({
			fields: answer?.fields ?? request.fields,
			refusal: answer?.refusal ?? null
		});
	},
	approveRequest: vi.fn(),
	rejectRequest: vi.fn()
}));
// The application targeting as `entities.ts` declares it, without the resolver
// and everything that one imports.
vi.mock('#lib/server/mcp/entities.ts', () => {
	const application = {
		page: (target: { id: number }) => ({
			name: 'application',
			path: `/applications/${target.id}`
		}),
		collection: { name: 'Applications', path: '/applications' }
	};
	return {
		targetingFor: (capability: string) =>
			['update_application_status', 'add_activity_record'].includes(capability) ? application : null
	};
});
// The pages of the verbs with neither a section nor a row. `tools.test.ts` holds
// the real one to an answer for every capability.
vi.mock('#lib/server/mcp/tools.ts', () => {
	const pages: Record<string, { name: string; path: string }> = {
		add_application: { name: 'Applications', path: '/applications' },
		edit_directives: { name: 'AI Instructions', path: '/data/directives' },
		edit_profile: { name: 'About You', path: '/profile/about' }
	};
	return { listPageFor: (capability: string) => pages[capability] ?? null };
});
vi.mock('#lib/server/profile/row-page.ts', () => ({
	rowPagePath: (name: string, _actor: unknown, id: number) => {
		state.rowReads.push(`${name} ${id}`);
		return Promise.resolve(state.rowPages.get(`${name} ${id}`) ?? null);
	}
}));

const { load } = await import('../+page.server');

type Target = { id: number; label: string; path?: string; report?: string };

let nextId = 1;

function request(capability: string, target: Target) {
	return {
		id: nextId++,
		capability,
		title: capability,
		source: 'mcp',
		target,
		fields: {} as Record<string, unknown>,
		previous: {},
		rationale: '',
		status: 'pending',
		createdAt: new Date(),
		decidedAt: null,
		editId: null
	};
}

function entry(capability: string, target: Target) {
	return {
		id: nextId++,
		capability,
		title: capability,
		source: 'mcp',
		direct: false,
		target,
		fields: {},
		previous: {},
		createdAt: new Date(),
		revertedAt: null,
		revertible: true,
		supersededBy: null
	};
}

/** The feed's links, requests and history apart, in the order it shows them. */
async function links(): Promise<{ pending: (string | null)[]; entries: (string | null)[] }> {
	const data = (await load({
		parent: async () => ({ selectedProfile: { id: 12 } }),
		locals: { user: { id: 'user-1' } },
		depends: () => {}
	} as unknown as Parameters<typeof load>[0])) as {
		pending: { link: string | null }[];
		entries: { link: string | null }[];
	};
	return {
		pending: data.pending.map((request) => request.link),
		entries: data.entries.map((entry) => entry.link)
	};
}

describe('what approving does', () => {
	it('is said where the change itself does not say it', async () => {
		const target = { id: 3, label: 'Cover letter' };
		state.pending = [
			{ ...request('add_letter_version', target), previous: { letter_content: 'Old.' } },
			request('add_letter_version', target),
			request('edit_language', { id: 5, label: 'Dutch' })
		];
		const data = (await load({
			parent: async () => ({ selectedProfile: { id: 12 } }),
			locals: { user: { id: 'user-1' } },
			depends: () => {}
		} as unknown as Parameters<typeof load>[0])) as { pending: { approval: string | null }[] };
		expect(data.pending.map((r) => r.approval)).toEqual([
			'Approving makes this the letter.',
			'It only adds it.',
			null
		]);
	});
});

beforeEach(() => {
	state.standing = new Map();
	state.drafts = new Map();
	state.pending = [];
	state.entries = [];
	state.rowReads = [];
	state.rowPages.clear();
});

describe('where the changes feed links', () => {
	it("sends a pending edit to the row's own page", async () => {
		state.rowPages.set('work_experience_project 300', '/profile/work-experience/8/projects/300');
		state.pending = [request('edit_work_experience_project', { id: 300, label: 'SJS — Engineer' })];

		expect((await links()).pending).toEqual(['/profile/work-experience/8/projects/300']);
	});

	it('sends the same change to the same page once it is applied', async () => {
		state.rowPages.set('work_experience_project 300', '/profile/work-experience/8/projects/300');
		state.entries = [entry('edit_work_experience_project', { id: 300, label: 'SJS — Engineer' })];

		expect((await links()).entries).toEqual(['/profile/work-experience/8/projects/300']);
	});

	it("reads a pending add's target as the profile it would add to, not as a row", async () => {
		state.pending = [
			request('add_work_experience_project', { id: 12, label: 'their role projects' })
		];

		expect((await links()).pending).toEqual(['/profile/work-experience']);
		expect(state.rowReads).toEqual([]);
	});

	it('sends an applied add to the row it made', async () => {
		state.rowPages.set('work_experience_project 333', '/profile/work-experience/8/projects/333');
		state.entries = [entry('add_work_experience_project', { id: 333, label: 'LLM evaluation' })];

		expect((await links()).entries).toEqual(['/profile/work-experience/8/projects/333']);
	});

	it('sends a reorder to the list, asked for or applied', async () => {
		state.pending = [
			request('reorder_work_experience_project', { id: 12, label: 'Role projects' })
		];
		state.entries = [entry('reorder_skill', { id: 12, label: 'Skills' })];

		expect(await links()).toEqual({
			pending: ['/profile/work-experience'],
			entries: ['/profile/skills']
		});
		expect(state.rowReads).toEqual([]);
	});

	it('names and opens the one group a reorder moved', async () => {
		state.rowPages.set(
			'work_experience_project_technology 19',
			'/profile/work-experience/8/projects/333'
		);
		const moved = request('reorder_work_experience_project_technology', {
			id: 12,
			label: 'Role project technologies'
		});
		moved.previous = { order: [19, 8], groups: [{ name: 'Organizer dashboard', ids: [19, 8] }] };
		const several = entry('reorder_work_experience_technology', {
			id: 12,
			label: 'Role technologies'
		});
		several.previous = {
			order: [1, 2],
			groups: [
				{ name: 'Engineer at A', ids: [1] },
				{ name: 'Engineer at B', ids: [2] }
			]
		};
		state.pending = [moved];
		state.entries = [several];

		const data = (await load({
			parent: async () => ({ selectedProfile: { id: 12 } }),
			locals: { user: { id: 'user-1' } },
			depends: () => {}
		} as unknown as Parameters<typeof load>[0])) as {
			pending: { link: string | null; target: Target }[];
			entries: { link: string | null; target: Target }[];
		};

		expect(data.pending[0]).toMatchObject({
			link: '/profile/work-experience/8/projects/333',
			target: { id: 12, label: 'Organizer dashboard' }
		});
		// Several groups keep the section's name, and the list it is on.
		expect(data.entries[0]).toMatchObject({
			link: '/profile/work-experience',
			target: { label: 'Role technologies' }
		});
		expect(state.rowReads).toEqual(['work_experience_project_technology 19']);
	});

	it('falls back to the list for a row with no page of its own, or one that is gone', async () => {
		state.entries = [
			entry('edit_skill', { id: 3003515, label: 'Golden datasets' }),
			entry('delete_work_experience_technology', { id: 4710, label: 'Semantic modeling' })
		];

		expect((await links()).entries).toEqual(['/profile/skills', '/profile/work-experience']);
	});

	it('sends an application change to the application, and a logged record to the list', async () => {
		state.pending = [
			request('update_application_status', { id: 74, label: 'Backend Engineer at NRC' }),
			request('add_activity_record', { id: 74, label: 'Backend Engineer at NRC' })
		];
		state.entries = [
			entry('update_application_status', { id: 74, label: 'Backend Engineer at NRC' }),
			// The record the add made, whose id is not an application's.
			entry('add_activity_record', { id: 158, label: 'Terms still open' })
		];

		expect(await links()).toEqual({
			pending: ['/applications/74', '/applications/74'],
			entries: ['/applications/74', '/applications']
		});
	});

	it('sends an added application to the application, and to the list until it is added', async () => {
		// Asked for, the target is the profile; applied, the application it made.
		state.pending = [request('add_application', { id: 12, label: 'their applications' })];
		state.entries = [entry('add_application', { id: 91, label: 'Engineer at Acme Corp' })];

		expect(await links()).toEqual({
			pending: ['/applications'],
			entries: ['/applications/91']
		});
	});

	it('keeps the path a text was logged with', async () => {
		state.entries = [
			entry('add_letter_version', {
				id: 5,
				label: 'Cover letter',
				path: '/applications/74/texts/5'
			})
		];

		expect((await links()).entries).toEqual(['/applications/74/texts/5']);
		expect(state.rowReads).toEqual([]);
	});

	it('sends a directives change to its page', async () => {
		state.entries = [entry('edit_directives', { id: 12, label: 'your AI instructions' })];

		expect((await links()).entries).toEqual(['/data/directives']);
	});

	it('sends a change of the profile texts to their page, asked for or applied', async () => {
		// No section and no row to name: the target is the profile itself.
		const target = { id: 12, label: 'your profile texts' };
		state.pending = [request('edit_profile', target)];
		state.entries = [entry('edit_profile', target)];

		expect(await links()).toEqual({
			pending: ['/profile/about'],
			entries: ['/profile/about']
		});
	});
});

describe('what came of a change', () => {
	it('is passed on where one change did several things', async () => {
		const target = { id: 12, label: 'Import Tasks', report: 'A: started.\nB: not started.' };
		state.entries = [entry('start_import_tasks', target), entry('edit_x', { id: 1, label: 'x' })];
		const data = (await load({
			parent: async () => ({ selectedProfile: { id: 12 } }),
			locals: { user: { id: 'user-1' } },
			depends: () => {}
		} as unknown as Parameters<typeof load>[0])) as { entries: { report: string | null }[] };
		expect(data.entries.map((e) => e.report)).toEqual(['A: started.\nB: not started.', null]);
	});
});

describe('approving a delete', () => {
	async function approve(form: Record<string, string>) {
		const { actions } = await import('../+page.server');
		const { getSelectedProfileId } = await import('../../../profile/utils');
		const { approveRequest } = await import('#lib/server/mcp/requests.ts');
		vi.mocked(getSelectedProfileId).mockResolvedValue(12);
		vi.mocked(approveRequest).mockResolvedValue({ ok: true, editId: 1 });

		const body = new FormData();
		for (const [key, value] of Object.entries(form)) body.set(key, value);
		await actions.approve({
			request: new Request('http://localhost/data/ai-changes?/approve', {
				method: 'POST',
				body
			}),
			cookies: {},
			locals: { user: { id: 'user-1' } },
			depends: () => {}
		} as unknown as Parameters<typeof actions.approve>[0]);

		return vi.mocked(approveRequest).mock.calls.at(-1);
	}

	it('passes on the confirmation only when the confirming form sent it', async () => {
		// The card's own Apply never sends it, and `approveRequest` refuses a
		// delete without it: that is what keeps a delete from being one click.
		expect(await approve({ id: '7', confirm: 'delete' })).toEqual([
			7,
			{ profileId: 12, isStaff: false },
			{ confirmedDelete: true }
		]);
		expect((await approve({ id: '7' }))?.[2]).toEqual({ confirmedDelete: false });
	});
});

describe('a request on the card', () => {
	async function cards() {
		const data = (await load({
			parent: async () => ({ selectedProfile: { id: 12 } }),
			locals: { user: { id: 'user-1' } },
			depends: () => {}
		} as unknown as Parameters<typeof load>[0])) as {
			pending: {
				id: number;
				replaces: number[];
				staleFields: string[];
				refusal: string | null;
				changes: { field: string; to: string }[];
			}[];
		};
		return data.pending;
	}

	it('lists the drafts it replaced, so their links land on it', async () => {
		const revised = request('edit_work_experience', { id: 5, label: 'Engineer at Acme' });
		state.pending = [revised];
		state.drafts = new Map([[revised.id, [revised.id - 2, revised.id - 1]]]);

		expect((await cards())[0].replaces).toEqual([revised.id - 2, revised.id - 1]);
	});

	it('says which fields changed under one written against an earlier version', async () => {
		// Approval would refuse it, so the card says why instead of offering Apply.
		state.pending = [
			request('edit_work_experience', { id: 5, label: 'Engineer at Acme' }),
			request('edit_work_experience', { id: 6, label: 'Intern at Globex' })
		];
		state.standing = new Map([
			[5, { refusal: { error: 'Changed since.', moved: ['work_experience.summary'] } }]
		]);

		const [stale, current] = await cards();
		expect(stale.staleFields).toEqual(['Summary']);
		// The card has its own sentence for this, built from the fields that moved.
		expect(stale.refusal).toBeNull();
		expect(current.staleFields).toEqual([]);
		expect(current.refusal).toBeNull();
		expect(current.replaces).toEqual([]);
	});

	it('says why one that approval would refuse for any other reason cannot be applied', async () => {
		// The entry it adds is already there, or the row it was about is gone. The
		// card used to offer Apply all the same, and pressing it could only fail.
		state.pending = [
			request('add_work_experience_technology', { id: 12, label: 'their role technologies' }),
			request('edit_work_experience', { id: 6, label: 'Intern at Globex' })
		];
		state.standing = new Map([
			[12, { refusal: { error: '"Python" is already a role technology', moved: [] } }],
			[6, { refusal: { error: 'You can no longer make this change.', moved: [] } }]
		]);

		const [duplicate, gone] = await cards();
		// A refusal written without its full stop is closed, so it reads as a sentence.
		expect(duplicate.refusal).toBe('"Python" is already a role technology.');
		expect(duplicate.staleFields).toEqual([]);
		expect(gone.refusal).toBe('You can no longer make this change.');
	});

	it('draws the card from the fields approval would write', async () => {
		// An addition names the entry it goes under, and that entry may have been
		// renamed since. The card says where it will land now.
		const add = request('add_work_experience_technology', {
			id: 12,
			label: 'their role technologies'
		});
		add.fields = { 'work_experience_technology.work_experience': 'Engineer at Acme' };
		state.pending = [add];
		state.standing = new Map([
			[
				12,
				{
					fields: { 'work_experience_technology.work_experience': 'Senior Engineer at Acme' }
				}
			]
		]);

		expect((await cards())[0].changes.map((change) => change.to)).toEqual([
			'Senior Engineer at Acme'
		]);
	});
});
