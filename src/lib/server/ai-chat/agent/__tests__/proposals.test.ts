/**
 * The checks a proposal passes before it is stored, shared by the structured
 * reply's list and the agent's write calls (planning/ASSISTANT-AGENT.md,
 * Phase 2). The registry is stubbed to two capabilities, as the route's test
 * stubs it, so the checks are tested and not the capabilities.
 */
import { describe, expect, it, vi } from 'vitest';

/** What a step would record in the trace, which nothing here sends. */
const recorded: { statusMessage?: string }[] = [];
vi.mock('#lib/server/monitoring/telemetry.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/monitoring/telemetry.ts')>()),
	traceStep: async (
		_name: string,
		_kind: string,
		work: () => Promise<unknown>,
		describe: (result: unknown) => { statusMessage?: string }
	) => {
		const result = await work();
		recorded.push(describe(result));
		return result;
	}
}));

vi.mock('#lib/server/ai-chat/capabilities.ts', () => ({
	CAPABILITIES: {
		edit_language: {
			title: 'Correct this language',
			fields: { 'language.name': 'string', 'language.proficiency': 'string' },
			validate: () => ({ ok: true }),
			current: () => Promise.resolve({ 'language.name': 'Dutch', 'language.proficiency': 'B2' })
		},
		edit_job_details: {
			title: "Edit the job's details",
			fields: { title: 'string', salary_min: 'int' },
			validate: (fields: Record<string, unknown>) =>
				fields.title === '' || fields.title === null
					? { ok: false, error: 'Title cannot be empty' }
					: { ok: true }
		},
		update_application_status: {
			title: 'Update the status',
			fields: { status: 'string', stage: 'string' },
			writesOneState: true,
			validate: () => ({ ok: true })
		},
		hide_language: {
			title: 'Hide this language',
			fields: {},
			validate: () => ({ ok: true }),
			current: () => Promise.resolve({})
		}
	},
	fieldsFromChanges: (capability: string, changes: { field: string; value: unknown }[]) => {
		const known: Record<string, string[]> = {
			edit_language: ['language.name', 'language.proficiency'],
			edit_job_details: ['title', 'salary_min'],
			update_application_status: ['status', 'stage'],
			hide_language: []
		};
		return Object.fromEntries(
			changes.filter((c) => known[capability].includes(c.field)).map((c) => [c.field, c.value])
		);
	}
}));

import {
	dedupeProposals,
	lastTextVersions,
	readProposal,
	traceProposal,
	renderDropNotice,
	versionReceipt
} from '../proposals';

const actor = { profileId: 12, isStaff: false };
const job = {
	capability: 'edit_job_details' as never,
	targets: [{ id: 3818, label: 'Data Engineer at Testco' }],
	current: { title: 'Data Engineer', salary_min: 5 }
};
const languages = {
	capability: 'edit_language' as never,
	targets: [
		{ id: 9, label: 'Dutch' },
		{ id: 10, label: 'German' }
	],
	current: null
};

describe('readProposal', () => {
	it('stores the capability, the row, the coerced fields and their before-image', async () => {
		const read = await readProposal(
			{
				capability: 'edit_job_details',
				rationale: 'You asked.',
				changes: [{ field: 'salary_min', value: 6 }]
			},
			[job],
			actor
		);
		expect(read).toEqual({
			ok: true,
			proposal: {
				capability: 'edit_job_details',
				rationale: 'You asked.',
				fields: { salary_min: 6 },
				previous: { salary_min: 5 },
				target: { id: 3818, label: 'Data Engineer at Testco' }
			}
		});
	});

	it('reads the named row for its before-image when the capability is live over several', async () => {
		const read = await readProposal(
			{
				capability: 'edit_language',
				target_id: 10,
				rationale: 'r',
				changes: [{ field: 'language.proficiency', value: 'C1' }]
			},
			[languages],
			actor
		);
		expect(read).toMatchObject({
			ok: true,
			proposal: { target: { id: 10, label: 'German' }, previous: { 'language.proficiency': 'B2' } }
		});
	});

	it('refuses a capability that was not live on this turn, by its title', async () => {
		const read = await readProposal(
			{ capability: 'edit_language', rationale: 'r', changes: [] },
			[job],
			actor
		);
		expect(read).toEqual({
			ok: false,
			drop: {
				what: 'Correct this language',
				why: "that isn't something you can change from this page",
				kind: 'unlive'
			}
		});
	});

	it('refuses one that named nothing, with no title to give it', async () => {
		expect(await readProposal({}, [job], actor)).toEqual({
			ok: false,
			drop: { what: null, why: "it didn't name a change to make", kind: 'unnamed' }
		});
	});

	it('needs the row named when several are live, and only from the list', async () => {
		const unnamed = await readProposal(
			{
				capability: 'edit_language',
				rationale: 'r',
				changes: [{ field: 'language.name', value: 'x' }]
			},
			[languages],
			actor
		);
		expect(unnamed).toMatchObject({
			ok: false,
			drop: { why: "it didn't say which one to change" }
		});

		const elsewhere = await readProposal(
			{ capability: 'edit_language', target_id: 11, rationale: 'r', changes: [] },
			[languages],
			actor
		);
		expect(elsewhere).toMatchObject({
			ok: false,
			drop: { why: "it named one that isn't on this page" }
		});
	});

	it('forgives a stray id when one row is live, unless the caller is strict', async () => {
		const candidate = {
			capability: 'edit_job_details',
			target_id: 1,
			rationale: 'r',
			changes: [{ field: 'salary_min', value: 6 }]
		};
		expect(await readProposal(candidate, [job], actor)).toMatchObject({
			ok: true,
			proposal: { target: { id: 3818 } }
		});
		expect(await readProposal(candidate, [job], actor, { strictTarget: true })).toMatchObject({
			ok: false,
			drop: { why: "it named one that isn't on this page" }
		});
		// The right id is fine either way.
		expect(
			await readProposal({ ...candidate, target_id: 3818 }, [job], actor, { strictTarget: true })
		).toMatchObject({ ok: true });
	});

	it('drops one that came back with no usable fields, and keeps a fieldless verb', async () => {
		const empty = await readProposal(
			{
				capability: 'edit_job_details',
				rationale: 'r',
				changes: [{ field: 'elsewhere', value: 1 }]
			},
			[job],
			actor
		);
		expect(empty).toMatchObject({ ok: false, drop: { why: 'it came back with no usable fields' } });

		const hide = await readProposal(
			{ capability: 'hide_language', target_id: 9, rationale: 'r', changes: [] },
			[
				{
					capability: 'hide_language' as never,
					targets: [{ id: 9, label: 'Dutch' }],
					current: null
				}
			],
			actor
		);
		expect(hide).toMatchObject({ ok: true, proposal: { fields: {} } });
	});

	it('leaves out a value the row already holds', async () => {
		const read = await readProposal(
			{
				capability: 'edit_job_details',
				rationale: 'r',
				changes: [
					{ field: 'title', value: 'Data Engineer' },
					{ field: 'salary_min', value: 6 }
				]
			},
			[job],
			actor
		);
		expect(read).toMatchObject({ ok: true });
		expect(read.ok && read.proposal.fields).toEqual({ salary_min: 6 });
		expect(read.ok && read.proposal.previous).toEqual({ salary_min: 5 });
	});

	it('drops one that changes nothing, without a notice to the user', async () => {
		const read = await readProposal(
			{
				capability: 'edit_job_details',
				rationale: 'r',
				changes: [{ field: 'title', value: 'Data Engineer' }]
			},
			[job],
			actor
		);
		expect(read).toMatchObject({ ok: false, drop: { kind: 'unchanged' } });
		expect(read.ok ? null : renderDropNotice([read.drop])).toBe('');
	});

	it('keeps a repeated value where the fields are one state', async () => {
		const status = {
			capability: 'update_application_status' as never,
			targets: [{ id: 7, label: 'Data Engineer at Testco' }],
			current: { status: 'interview', stage: 'first' }
		};
		const read = await readProposal(
			{
				capability: 'update_application_status',
				rationale: 'r',
				changes: [
					{ field: 'status', value: 'interview' },
					{ field: 'stage', value: 'second' }
				]
			},
			[status],
			actor
		);
		expect(read.ok && read.proposal.fields).toEqual({ status: 'interview', stage: 'second' });
	});

	it("drops what the capability's own validate refuses, with its reason", async () => {
		const read = await readProposal(
			{ capability: 'edit_job_details', rationale: 'r', changes: [{ field: 'title', value: '' }] },
			[job],
			actor
		);
		expect(read).toEqual({
			ok: false,
			drop: { what: "Edit the job's details", why: 'Title cannot be empty', kind: 'invalid' }
		});
	});
});

describe('dedupeProposals', () => {
	it('keeps one card per capability and row, and both rows of one capability', () => {
		const p = (capability: string, id: number) => ({
			capability,
			rationale: '',
			fields: {},
			previous: {},
			target: { id, label: '' }
		});
		expect(
			dedupeProposals([p('edit_language', 9), p('edit_language', 10), p('edit_language', 9)])
		).toEqual([p('edit_language', 9), p('edit_language', 10)]);
	});
});

describe('renderDropNotice', () => {
	it('is empty for no drops and names each drop in the user’s terms', () => {
		expect(renderDropNotice([])).toBe('');
		const notice = renderDropNotice([
			{
				what: 'Correct this language',
				why: 'it named one that isn’t on this page',
				kind: 'target'
			},
			{ what: null, why: 'it didn’t name a change to make', kind: 'unnamed' }
		]);
		expect(notice).toContain("*Some changes I described couldn't be offered:*");
		expect(notice).toContain('- **Correct this language** — it named one that isn’t on this page.');
		expect(notice).toContain("- One change didn't come through: it didn’t name a change to make.");
	});
});

describe('versions of the open text', () => {
	const version = (capability: string, id: number, text: string) => ({
		proposal: { capability, target: { id, label: 'x' }, fields: { text } } as never
	});

	it('keeps the last of one text, and every other proposal', () => {
		const first = version('add_letter_version', 3, 'one');
		const other = version('add_letter_version', 4, 'other letter');
		const edit = version('edit_job_details', 3, 'a');
		const editAgain = version('edit_job_details', 3, 'b');
		const last = version('add_letter_version', 3, 'two');
		expect(lastTextVersions([first, other, edit, editAgain, last])).toEqual([
			other,
			edit,
			editAgain,
			last
		]);
	});

	it('has a receipt only once it is written', () => {
		const target = { path: '/applications/16/texts/3' };
		expect(
			versionReceipt({ disposition: 'version', created_row: { label: 'Version 4' }, target })
		).toEqual({ label: 'Version 4', path: '/applications/16/texts/3' });
		expect(versionReceipt({ disposition: 'refused', created_row: null, target })).toBeNull();
		expect(versionReceipt({ disposition: null, created_row: null, target })).toBeNull();
	});
});

describe('traceProposal', () => {
	it('records the kind of a dropped proposal, and not the reason, which may quote the profile', async () => {
		const why = 'it names "Example Clinic", which is not on the profile';
		await traceProposal({ capability: 'edit_language' } as never, async () => ({
			ok: false,
			drop: { what: null, why, kind: 'invalid' }
		}));
		expect(recorded.at(-1)?.statusMessage).toBe('dropped: invalid');
		expect(JSON.stringify(recorded.at(-1))).not.toContain('Example Clinic');
	});
});
