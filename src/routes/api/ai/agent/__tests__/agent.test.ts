/**
 * Tests for the assistant chat endpoint.
 *
 * The one that earns its keep is the placeholder-defaults case. The chat's
 * templates reference every evidence placeholder, so unfilled ones have to be
 * pre-filled with "" or they ship to the model as the literal "${jobDetails}".
 * Passing those empties as `customVariables` looks equivalent to passing them
 * as `placeholderDefaults` and is the opposite: customVariables are the
 * deliberate override, so they blanked the six sources the same call had just
 * assembled. The assistant told a user it "can't access your uploaded
 * documents" on a page whose scope had just fetched them, and nothing in the
 * type system or the test suite noticed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorTracker } from '#lib/server/monitoring/error-tracker.ts';

const mockCreateAndGenerate = vi.fn();
const mockResolveChatContext = vi.fn();
const mockSpendBlock = vi.fn();
const mockRunTurn = vi.fn();
const mockStreamTurn = vi.fn();
// Whether the session is staff: the route reads it from the session claims,
// which requireAuth is mocked to return without.
const mockIsStaff = vi.fn(() => false);
vi.mock('../scope', () => ({ isStaffUser: () => mockIsStaff() }));
// The agent flag, flipped per test: off is today's call to the byte.
const flags = vi.hoisted(() => ({ assistantAgent: false }));

vi.mock('#lib/server/config.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('#lib/server/config.ts')>();
	return {
		...original,
		config: new Proxy(original.config, {
			get: (target, key) =>
				key === 'assistantAgent' ? flags.assistantAgent : target[key as keyof typeof target]
		})
	};
});

vi.mock('#lib/server/ai-chat/agent/turn.ts', () => ({
	runTurn: (...a: unknown[]) => mockRunTurn(...a),
	streamTurn: (...a: unknown[]) => mockStreamTurn(...a)
}));

vi.mock('#lib/server/ai-chat/agent/events.ts', () => ({
	describeRead: (call: { name: string; args: Record<string, unknown> }) =>
		`${call.name} ${Object.values(call.args).join('/')}`.trim()
}));
const mockInsertValues = vi.fn();
const mockProposalInsert = vi.fn();
const mockRequireCredits = vi.fn().mockResolvedValue(undefined);

vi.mock('#lib/server/db/index.ts', () => {
	const selectChain = {
		from: () => selectChain,
		where: () => selectChain,
		orderBy: () => selectChain,
		limit: () => Promise.resolve([])
	};
	return {
		dbDirect: {
			select: () => selectChain,
			// Keyed on the table, because the two inserts are no longer
			// interchangeable: the message insert's second row is the assistant turn
			// the proposals hang off, and the proposal insert returns one id per
			// proposal — which is what the client posts back to apply one.
			insert: (table: { _name?: string }) => ({
				values: (rows: unknown) => {
					if (table?._name === 'agent_message_proposals') {
						mockProposalInsert(rows);
						const list = Array.isArray(rows) ? rows : [rows];
						return {
							returning: () => Promise.resolve(list.map((_, i) => ({ id: 900 + i })))
						};
					}
					mockInsertValues(rows);
					return {
						returning: () => Promise.resolve([{ id: 100 }, { id: 101 }])
					};
				}
			}),
			update: () => ({ set: () => ({ where: () => Promise.resolve() }) })
		}
	};
});

const mockEq = vi.fn((_c: unknown, v: unknown) => v);

vi.mock('drizzle-orm', () => ({
	eq: (...a: [unknown, unknown]) => mockEq(...a),
	and: vi.fn((...a: unknown[]) => a),
	desc: vi.fn((c: unknown) => c)
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	agent_conversations: {
		id: 'ac.id',
		user_id: 'ac.user_id',
		profile_id: 'ac.profile_id'
	},
	agent_messages: { id: 'am.id', conversation_id: 'am.conversation_id' },
	agent_message_proposals: { _name: 'agent_message_proposals', id: 'amp.id' }
}));

vi.mock('#lib/server/utils/api-helpers.ts', () => ({
	requireAuth: () => ({ id: 'user-1' }),
	requireProfileAccess: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('#lib/server/validation/api-schemas.ts', () => ({
	agentChatSchema: {},
	parseBody: (_s: unknown, body: unknown) => body
}));

vi.mock('#lib/server/billing/require-credits.ts', () => ({
	requireCredits: (...a: unknown[]) => mockRequireCredits(...a)
}));

vi.mock('#lib/server/ai-chat/utils.ts', () => ({
	createAndGenerateAiChat: (...a: unknown[]) => mockCreateAndGenerate(...a),
	reserveAiChatId: async () => 4242,
	reserveConversationId: async () => 4343,
	spendBlock: (...a: unknown[]) => mockSpendBlock(...a)
}));

vi.mock('#lib/server/ai-chat/chat-context.ts', () => ({
	resolveChatContext: (...a: unknown[]) => mockResolveChatContext(...a)
}));

vi.mock('#lib/server/ai-chat/capabilities.ts', () => ({
	CAPABILITIES: {
		edit_language: {
			title: 'Correct this language',
			// The endpoint reads this to tell a capability that asked for values
			// and got none from one that asks for none at all.
			fields: { 'language.name': 'string', 'language.proficiency': 'string' },
			validate: () => ({ ok: true }),
			// Never reached: a proposal naming a row outside the offered list must
			// be refused before anything reads that row's values.
			current: () => Promise.resolve({ 'language.name': 'Dutch' })
		},
		edit_job_details: {
			title: "Edit the job's details",
			fields: { title: 'string', salary_min: 'int', cv_sent_through: 'string' },
			// Enough of the real rule to exercise the reject path — an empty title
			// is the one thing validateJobFields refuses outright. The endpoint's
			// job is to surface whatever a validate() returns, not to know which
			// rule produced it.
			validate: (fields: Record<string, unknown>) =>
				fields.title === '' || fields.title === null
					? { ok: false, error: 'Title cannot be empty' }
					: { ok: true }
		}
	},
	buildProposalSchema: () => ({ schema: true }),
	liveLanguages: () => [],
	describeProposalChanges: () => [{ field: 'salary_min', label: 'Salary min', from: '5', to: '6' }],
	fieldsFromChanges: (_c: string, changes: { field: string; value: unknown }[]) =>
		Object.fromEntries(changes.map((c) => [c.field, c.value])),
	renderCapabilityPrompt: () => 'CAPABILITY BLOCK'
}));

// Reached through the proposal checks, which only ask it whether a capability
// writes a text; its own imports go to tables this file does not mock.
vi.mock('#lib/server/ai-chat/text-version-capabilities.ts', () => ({
	isTextCapability: (name: string) => /^add_(?:letter|question)_version$/.test(name)
}));

// The direct-write gate and the product scores, mocked so the route's wiring
// can be read: what it hands the gate, and what it answers and scores with.
// The gate's own behaviour is ai-chat/__tests__/direct-log.test.ts.
const mockLogReported = vi.fn();
vi.mock('#lib/server/ai-chat/direct-log.ts', () => ({
	logReportedEvents: (...a: unknown[]) => mockLogReported(...a)
}));
const mockScore = vi.fn();
vi.mock('#lib/server/monitoring/product-scores.ts', () => ({
	scoreGeneration: (...a: unknown[]) => mockScore(...a)
}));

import { POST } from '../+server';
import { CHAT_CONTEXT_PLACEHOLDERS } from '../placeholders';
import { promptTemplates } from '#lib/server/ai-chat/prompt-templates.ts';
import { promptVariables } from '#lib/server/ai-chat/render-prompt.ts';

/** The evidence placeholders the chat templates reference. */
const EVIDENCE_KEYS = [
	'jobDetails',
	'applicationActivity',
	'applicationActivity',
	'relevantProjects',
	'relevantStories',
	'relevantApplicationTexts'
];

function event(
	message = 'What does this job ask for?',
	overrides: Record<string, unknown> = {},
	headers: Record<string, string> = {}
) {
	return {
		locals: { user: { id: 'user-1' } },
		request: {
			headers: new Headers(headers),
			json: async () => ({
				profile_id: 12,
				conversation_id: null,
				message,
				route: '/(app)/jobs/[id]',
				routeParams: { id: '3818' },
				...overrides
			})
		}
	} as never;
}

/** What createAndGenerateAiChat was called with, by argument position. */
function callArgs() {
	const [, promptKey, customVariables, , options] = mockCreateAndGenerate.mock.calls[0];
	return { promptKey, customVariables, options };
}

beforeEach(() => {
	vi.clearAllMocks();
	flags.assistantAgent = false;
	mockIsStaff.mockReturnValue(false);
	mockSpendBlock.mockResolvedValue(null);
	mockLogReported.mockResolvedValue(new Map());
	mockRequireCredits.mockResolvedValue(undefined);
	mockResolveChatContext.mockResolvedValue({
		context: { sources: ['profile', 'job'] },
		capabilities: []
	});
	mockCreateAndGenerate.mockResolvedValue({
		success: true,
		aiChat: { id: 7, response: "Here's what it asks for." }
	});
});

describe('evidence placeholders', () => {
	it('passes the empty placeholders as defaults, not as overrides', async () => {
		// The regression. As customVariables these win over the assembled
		// evidence and blank it; as placeholderDefaults they sit underneath and
		// only cover what wasn't assembled.
		await POST(event());

		const { customVariables, options } = callArgs();
		for (const key of EVIDENCE_KEYS) {
			expect(
				customVariables,
				`${key} must not be sent as a customVariable — it would override the assembled source`
			).not.toHaveProperty(key);
			expect(options.placeholderDefaults).toHaveProperty(key, '');
		}
	});

	it('covers every placeholder the chat templates reference', async () => {
		// The list above is hand-written and the templates are hand-written, so
		// nothing but this connects them before a turn runs. An un-supplied
		// placeholder used to ship to the model as the literal text
		// "${assistantAbilities}", which is how a whole context block could be
		// added, wired, and silently never sent. createAndGenerateAiChat now
		// refuses it outside production, but only on a route someone opens.
		const assembled = new Set([...CHAT_CONTEXT_PLACEHOLDERS, 'data', 'message']);

		for (const key of ['personal_agent_chat', 'personal_agent_chat_capable'] as const) {
			const template = promptTemplates[key];
			for (const name of promptVariables(`${template.system_prompt}\n${template.user_prompt}`)) {
				expect(assembled, `${key} references \${${name}}`).toContain(name);
			}
		}
	});

	it('still sends the message as a real variable', async () => {
		await POST(event('Tell me about this role'));
		expect(callArgs().customVariables).toMatchObject({
			message: 'Tell me about this role'
		});
	});
});

describe('resuming a thread', () => {
	it('matches the thread on the profile as well as the user', async () => {
		// A thread is conducted AS a profile — every turn is answered from that
		// profile's material and stamped with its id. Appending under a different
		// one produced a transcript that changed applicant partway through with
		// nothing marking where.
		await POST(event('Carry on', { conversation_id: 5 }));

		expect(mockEq).toHaveBeenCalledWith('ac.profile_id', 12);
		expect(mockEq).toHaveBeenCalledWith('ac.user_id', 'user-1');
	});

	it('404s a thread belonging to another profile rather than appending', async () => {
		// The select mock resolves to [], which is what a profile mismatch looks
		// like. Silently starting a new thread instead would be worse: the user
		// would see their message answered with none of the context they built up.
		const res = await POST(event('Carry on', { conversation_id: 5 }));

		expect(res.status).toBe(404);
		expect(mockCreateAndGenerate).not.toHaveBeenCalled();
	});
});

describe('capability routing', () => {
	it('uses the plain prompt and no schema when nothing is proposable', async () => {
		await POST(event());

		const { promptKey, customVariables, options } = callArgs();
		expect(promptKey).toBe('personal_agent_chat');
		expect(options.responseSchema).toBeUndefined();
		// No capability block either — a question-only page pays nothing for this.
		expect(customVariables).not.toHaveProperty('capabilities');
	});

	it('switches template and schema when something is proposable', async () => {
		mockResolveChatContext.mockResolvedValue({
			context: { sources: ['profile', 'job'] },
			capabilities: [
				{
					capability: 'edit_job_details',
					targets: [{ id: 3818, label: 'Data Engineer at Testco' }],
					current: { salary_min: 5 }
				}
			]
		});
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: {
				id: 7,
				response: JSON.stringify({
					reply: 'I can do that.',
					proposals: [
						{
							capability: 'edit_job_details',
							rationale: 'You asked.',
							changes: [{ field: 'salary_min', value: 6 }]
						}
					]
				})
			}
		});

		const res = await POST(event('Set the salary to 6'));
		const body = await res.json();

		expect(callArgs().promptKey).toBe('personal_agent_chat_capable');
		expect(callArgs().options.responseSchema).toBeDefined();
		expect(callArgs().customVariables).toHaveProperty('capabilities', 'CAPABILITY BLOCK');
		expect(body.reply).toBe('I can do that.');
		expect(body.proposals).toHaveLength(1);
		// The id the card posts back is the proposal row's, not the message's.
		expect(body.proposals[0]).toMatchObject({
			capability: 'edit_job_details',
			id: 900
		});
		// And it hangs off the assistant turn, which is the second inserted row.
		expect(mockProposalInsert).toHaveBeenCalledWith([expect.objectContaining({ message_id: 101 })]);
	});

	it("resolves capabilities against the session's staff flag", async () => {
		// Never from the request body — `route` and `routeParams` come from there,
		// and once they gate a write everything derived from them is re-derived.
		await POST(event());
		expect(mockResolveChatContext).toHaveBeenCalledWith(
			expect.objectContaining({ profileId: 12, isStaff: false })
		);
	});
});

describe('degrading a bad structured reply', () => {
	beforeEach(() => {
		mockResolveChatContext.mockResolvedValue({
			context: { sources: ['profile', 'job'] },
			capabilities: [
				{
					capability: 'edit_job_details',
					targets: [{ id: 3818, label: 'Data Engineer at Testco' }],
					current: {}
				}
			]
		});
	});

	it('keeps the answer when the model returns prose instead of JSON', async () => {
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: { id: 7, response: 'Sorry, plain text here.' }
		});

		const body = await (await POST(event())).json();
		expect(body.reply).toBe('Sorry, plain text here.');
		expect(body.proposals).toEqual([]);
	});

	it("drops a proposal naming a capability that wasn't live", async () => {
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: {
				id: 7,
				response: JSON.stringify({
					reply: 'Done.',
					proposals: [
						{
							capability: 'edit_application_details',
							rationale: 'x',
							changes: [{ field: 'cv_sent_through', value: 'LinkedIn' }]
						}
					]
				})
			}
		});

		const body = await (await POST(event())).json();
		expect(body.proposals).toEqual([]);
		// The answer survives, and now says the change didn't. A bare "Done." with
		// no card is the assistant claiming to have done something it hasn't.
		expect(body.reply).toContain('Done.');
		expect(body.reply).toContain("couldn't be offered");
		expect(body.reply).toContain('this page');
	});

	it('drops a proposal with no usable changes', async () => {
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: {
				id: 7,
				response: JSON.stringify({
					reply: 'Nothing to change.',
					proposals: [
						{
							capability: 'edit_job_details',
							rationale: 'x',
							changes: []
						}
					]
				})
			}
		});

		const body = await (await POST(event())).json();
		expect(body.proposals).toEqual([]);
		expect(body.reply).toContain('Nothing to change.');
		expect(body.reply).toContain('no usable fields');
		// Named in the user's terms. The capability id is ours and means nothing
		// to them.
		expect(body.reply).toContain("Edit the job's details");
		expect(body.reply).not.toContain('edit_job_details');
	});

	it('persists the notice with the message, so a reload still shows it', async () => {
		// The whole point of appending to the reply rather than returning it
		// beside: threads resume for 12h, and a notice that lives only in the HTTP
		// response leaves the reloaded transcript back where it started — a reply
		// describing a change with no card and no explanation.
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: {
				id: 7,
				response: JSON.stringify({
					reply: 'Fixed the salary.',
					proposals: [
						{
							capability: 'edit_job_details',
							rationale: 'x',
							changes: [{ field: 'title', value: '' }]
						}
					]
				})
			}
		});

		const body = await (await POST(event())).json();
		// The conversation insert goes through the same mock, so find the call
		// that carried the exchange rather than assuming it came first.
		const rows = mockInsertValues.mock.calls.map(([v]) => v).find((v) => Array.isArray(v)) as {
			role: string;
			content: string;
		}[];
		const [, assistantRow] = rows;
		expect(assistantRow.role).toBe('assistant');
		expect(assistantRow.content).toBe(body.reply);
		expect(assistantRow.content).toContain("couldn't be offered");
		// The validator's own words, not a generic apology: it is written for the
		// user already, and it is the only thing that says what to do differently.
		expect(assistantRow.content).toContain('Title cannot be empty');
	});

	it('keeps the good proposal when its partner is unusable', async () => {
		// The point of separate cards: one bad entry must not take the other down
		// with it. Under the old single-proposal shape this was not expressible.
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: {
				id: 7,
				response: JSON.stringify({
					reply: 'Did what I could.',
					proposals: [
						{
							capability: 'edit_application_details',
							rationale: 'not live here',
							changes: [{ field: 'cv_sent_through', value: 'LinkedIn' }]
						},
						{
							capability: 'edit_job_details',
							rationale: 'live',
							changes: [{ field: 'salary_min', value: 6 }]
						}
					]
				})
			}
		});

		const body = await (await POST(event())).json();
		expect(body.proposals).toHaveLength(1);
		expect(body.proposals[0].capability).toBe('edit_job_details');
	});

	it('keeps one card per capability when the model repeats itself', async () => {
		// Two cards over the same row would let the user apply both, and the
		// second write would silently overwrite the first.
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: {
				id: 7,
				response: JSON.stringify({
					reply: 'Twice over.',
					proposals: [
						{
							capability: 'edit_job_details',
							rationale: 'first',
							changes: [{ field: 'salary_min', value: 6 }]
						},
						{
							capability: 'edit_job_details',
							rationale: 'second',
							changes: [{ field: 'salary_min', value: 9 }]
						}
					]
				})
			}
		});

		const body = await (await POST(event())).json();
		expect(body.proposals).toHaveLength(1);
		expect(body.proposals[0].rationale).toBe('first');
		// And says nothing about it. Both entries were the same KIND of change, so
		// the user has a card for what the reply described — a note here would be
		// describing our deduplication, not a change they are missing.
		expect(body.reply).toBe('Twice over.');
	});
});

/**
 * What a failed structured generation must not do.
 *
 * `withStructuredOutput` returns a null parse when the model produces nothing
 * usable, and JSON.stringify(null) is the string "null" — which reached here,
 * survived JSON.parse, and threw on `.reply`. The user saw "Internal Error"
 * for a turn that had already cost 1783 output tokens and two credits.
 *
 * Fixed at the LLM layer, where a null parse is now the failure it always was.
 * Pinned here as well because this function's whole contract is that a bad
 * model response costs the user an answer, never a stack trace.
 */
describe('a response that is valid JSON but not an object', () => {
	beforeEach(() => {
		mockResolveChatContext.mockResolvedValue({
			context: { sources: ['profile', 'job'] },
			capabilities: [
				{
					capability: 'edit_job_details',
					targets: [{ id: 3818, label: 'Data Engineer at Testco' }],
					current: {}
				}
			]
		});
	});

	it.each([
		['null', 'null'],
		['a bare array', '[]'],
		['a number', '42'],
		['a quoted string', '"just text"']
	])('degrades on %s instead of throwing', async (_label, response) => {
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: { id: 7, response }
		});

		const res = await POST(event());
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.success).toBe(true);
		expect(body.proposals).toEqual([]);
		expect(typeof body.reply).toBe('string');
	});
});

describe('naming a row on a list page', () => {
	const LANGUAGES = [
		{ id: 11, label: 'Dutch' },
		{ id: 22, label: 'German' }
	];

	function liveOverList() {
		mockResolveChatContext.mockResolvedValue({
			context: { sources: ['profile'] },
			capabilities: [{ capability: 'edit_language', targets: LANGUAGES, current: null }]
		});
	}

	function reply(proposals: unknown[]) {
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: { id: 7, response: JSON.stringify({ reply: 'Done.', proposals }) }
		});
	}

	beforeEach(liveOverList);

	it('applies the proposal to the row the model named', async () => {
		reply([
			{
				capability: 'edit_language',
				target_id: 22,
				rationale: 'x',
				changes: [{ field: 'language.name', value: 'Deutsch' }]
			}
		]);

		const body = await (await POST(event())).json();
		expect(body.proposals).toHaveLength(1);
		expect(body.proposals[0].target).toEqual({ id: 22, label: 'German' });
	});

	it('refuses a row it was not offered, rather than resolving it', async () => {
		// The whole rule: the model may NAME a row, never reach one. 99 may well
		// exist and may well be this profile's — it was not on the page.
		reply([
			{
				capability: 'edit_language',
				target_id: 99,
				rationale: 'x',
				changes: [{ field: 'language.name', value: 'Klingon' }]
			}
		]);

		const body = await (await POST(event())).json();
		expect(body.proposals).toEqual([]);
		expect(body.reply).toContain("isn't on this page");
	});

	it('refuses a proposal that never said which row', async () => {
		reply([
			{
				capability: 'edit_language',
				rationale: 'x',
				changes: [{ field: 'language.name', value: 'Nederlands' }]
			}
		]);

		const body = await (await POST(event())).json();
		expect(body.proposals).toEqual([]);
		expect(body.reply).toContain("didn't say which one");
	});

	it('keeps two proposals when they name different rows', async () => {
		// The dedup is keyed on capability AND row. Keyed on the capability alone
		// this second card would vanish, and the reply would promise an edit the
		// user was never offered.
		reply([
			{
				capability: 'edit_language',
				target_id: 11,
				rationale: 'a',
				changes: [{ field: 'language.name', value: 'Nederlands' }]
			},
			{
				capability: 'edit_language',
				target_id: 22,
				rationale: 'b',
				changes: [{ field: 'language.name', value: 'Deutsch' }]
			}
		]);

		const body = await (await POST(event())).json();
		expect(body.proposals.map((p: { target: { id: number } }) => p.target.id)).toEqual([11, 22]);
	});

	it('still keeps one card when two proposals name the same row', async () => {
		reply([
			{
				capability: 'edit_language',
				target_id: 11,
				rationale: 'a',
				changes: [{ field: 'language.name', value: 'Nederlands' }]
			},
			{
				capability: 'edit_language',
				target_id: 11,
				rationale: 'b',
				changes: [{ field: 'language.name', value: 'Hollands' }]
			}
		]);

		const body = await (await POST(event())).json();
		expect(body.proposals).toHaveLength(1);
	});
});

describe('logging a reported event without a click', () => {
	const JOB = { id: 3818, label: 'Data Engineer at Acme' };

	beforeEach(() => {
		mockResolveChatContext.mockResolvedValue({
			context: { sources: ['profile'] },
			capabilities: [{ capability: 'edit_job_details', targets: [JOB], current: { title: 'x' } }]
		});
		mockCreateAndGenerate.mockResolvedValue({
			success: true,
			aiChat: {
				id: 7,
				response: JSON.stringify({
					reply: 'Noted.',
					proposals: [
						{
							capability: 'edit_job_details',
							rationale: 'x',
							changes: [{ field: 'salary_min', value: 6 }]
						}
					]
				})
			}
		});
	});

	function appliedScores() {
		return mockScore.mock.calls.filter(([, name]) => name === 'proposal_applied');
	}

	it('hands the gate the stored proposals, the message and the paste marks', async () => {
		await POST(event('he replied: fine by us', { pasted: ['fine by us'] }));

		expect(mockLogReported).toHaveBeenCalledWith(
			expect.objectContaining({
				actor: { profileId: 12, isStaff: false },
				message: 'he replied: fine by us',
				pasted: ['fine by us'],
				reply: 'Noted.',
				proposals: [
					{ id: 900, capability: 'edit_job_details', fields: { salary_min: 6 }, target: JOB }
				]
			})
		);
	});

	it('answers with a direct write as applied, and scores it applied once', async () => {
		mockLogReported.mockResolvedValue(
			new Map([
				[
					900,
					{
						disposition: 'direct',
						written: {
							appliedAt: new Date('2026-09-27T10:00:00Z'),
							createdRow: { id: 5, label: 'Salary noted' },
							editId: 77
						}
					}
				]
			])
		);

		const body = await (await POST(event())).json();

		expect(body.proposals[0]).toMatchObject({
			id: 900,
			applied_at: '2026-09-27T10:00:00.000Z',
			disposition: 'direct',
			undone_at: null
		});
		// Once, with its final value: an "unapplied" score sent first would race it.
		expect(appliedScores()).toEqual([[7, 'proposal_applied', 'proposal:900', true]]);
		expect(mockScore).toHaveBeenCalledWith(7, 'edit_undone', 'edit:77', false);
	});

	it('keeps every proposal a card when the gate fails, and still answers', async () => {
		mockLogReported.mockRejectedValue(new Error('database went away'));

		const res = await POST(event());
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body.proposals[0]).toMatchObject({ applied_at: null, disposition: null });
		expect(appliedScores()).toEqual([[7, 'proposal_applied', 'proposal:900', false]]);
	});
});

/**
 * With the agent on (planning/ASSISTANT-AGENT.md, Phase 4): the turn is the
 * graph, answered as JSON in the shape the panel consumed before, or as the
 * stream of its steps when the client asks for one. The turn itself is
 * mocked; what it does is graph.test.ts.
 */
describe('with the agent on', () => {
	const outcome = {
		reply: 'From the graph.',
		conversation: { id: 4343, title: 'What does this job ask for?' },
		messageId: 101,
		proposals: [],
		reads: [{ tool: 'read_job', args: { job_id: 3818 }, chars: 500, ms: 3, round: 1, ok: true }],
		capabilityRecord: { entries: [], chars: 0, budgetChars: 0 },
		aiChatId: 4242,
		rounds: 2,
		capped: null
	};

	/** The stream's events, one per `data:` frame. */
	async function framesOf(res: Response) {
		const text = await res.text();
		return text
			.split('\n\n')
			.filter(Boolean)
			.map((frame) => JSON.parse(frame.replace(/^data: /, '')));
	}

	beforeEach(() => {
		flags.assistantAgent = true;
		mockRunTurn.mockResolvedValue(outcome);
	});

	it("is today's call to the byte with the flag off", async () => {
		flags.assistantAgent = false;
		await POST(event());
		expect(mockCreateAndGenerate).toHaveBeenCalledTimes(1);
		expect(mockRunTurn).not.toHaveBeenCalled();
		expect(mockStreamTurn).not.toHaveBeenCalled();
	});

	it('runs the turn as the graph and answers the shape the panel knows, with the reads', async () => {
		const res = await POST(event('What does this job ask for?', { pasted: ['a paste'] }));
		const body = await res.json();

		expect(mockCreateAndGenerate).not.toHaveBeenCalled();
		expect(mockRunTurn).toHaveBeenCalledWith({
			userId: 'user-1',
			profileId: 12,
			isStaff: false,
			conversation: null,
			conversationId: 4343,
			aiChatId: 4242,
			message: 'What does this job ask for?',
			route: '/(app)/jobs/[id]',
			routeParams: { id: '3818' },
			pasted: ['a paste']
		});
		expect(body).toEqual({
			success: true,
			reply: 'From the graph.',
			conversation_id: 4343,
			title: 'What does this job ask for?',
			message_id: 101,
			proposals: [],
			reads: [{ tool: 'read_job', label: 'read_job 3818' }]
		});
	});

	it('gives staff the record, the reads in full, the rounds and the cap', async () => {
		mockIsStaff.mockReturnValue(true);
		const res = await POST(event());
		const body = await res.json();
		expect(mockRunTurn).toHaveBeenCalledWith(expect.objectContaining({ isStaff: true }));
		expect(body).toMatchObject({
			capabilityRecord: { entries: [] },
			readRecords: outcome.reads,
			rounds: 2,
			capped: null
		});
	});

	it('streams the steps, the tool calls and the reply, in that order, when asked to', async () => {
		mockStreamTurn.mockImplementation(
			async (_input: unknown, onEvent: (event: unknown) => void) => {
				onEvent({ type: 'step', node: 'prepare' });
				onEvent({ type: 'step', node: 'agent' });
				onEvent({ type: 'tool', name: 'read_job', label: 'Reading job 3818', status: 'started' });
				onEvent({ type: 'tool', name: 'read_job', label: 'Reading job 3818', status: 'done' });
				return outcome;
			}
		);

		const res = await POST(event('x', {}, { accept: 'text/event-stream' }));

		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('text/event-stream');
		expect(res.headers.get('cache-control')).toBe('no-cache');
		const frames = await framesOf(res);
		expect(frames.map((f) => f.type)).toEqual(['step', 'step', 'tool', 'tool', 'reply']);
		expect(frames[2]).toMatchObject({ label: 'Reading job 3818', status: 'started' });
		expect(frames[4]).toMatchObject({
			success: true,
			reply: 'From the graph.',
			conversation_id: 4343,
			message_id: 101,
			reads: [{ tool: 'read_job', label: 'read_job 3818' }]
		});
		expect(mockRunTurn).not.toHaveBeenCalled();
	});

	it('ends the stream with an error when the turn fails, after the steps it reached', async () => {
		mockStreamTurn.mockImplementation(
			async (_input: unknown, onEvent: (event: unknown) => void) => {
				onEvent({ type: 'step', node: 'prepare' });
				throw new Error('database went away');
			}
		);

		const res = await POST(event('x', {}, { accept: 'text/event-stream' }));
		const frames = await framesOf(res);
		expect(frames.map((f) => f.type)).toEqual(['step', 'error']);
		expect(frames[1].message).toBe('The assistant could not respond.');
	});

	it('finishes the turn when the reader goes away mid-stream', async () => {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		let finished!: (value: unknown) => void;
		const done = new Promise((resolve) => (finished = resolve));
		mockStreamTurn.mockImplementation(
			async (_input: unknown, onEvent: (event: unknown) => void) => {
				onEvent({ type: 'step', node: 'prepare' });
				await gate;
				// The page has navigated: these would throw on a cancelled stream.
				onEvent({ type: 'step', node: 'agent' });
				onEvent({ type: 'tool', name: 'read_job', label: 'Reading job 3818', status: 'done' });
				finished(outcome);
				return outcome;
			}
		);

		const logError = vi.spyOn(errorTracker, 'logError');
		const res = await POST(event('x', {}, { accept: 'text/event-stream' }));
		const reader = res.body!.getReader();
		await reader.read();
		await reader.cancel();
		release();

		expect(await done).toBe(outcome);
		// The reply event and the close after the cancel throw nothing either.
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(logError).not.toHaveBeenCalled();
		logError.mockRestore();
	});

	it('answers a failed turn with 422 and the same words as before', async () => {
		mockRunTurn.mockRejectedValue(new Error('groq: failed to generate JSON'));
		const res = await POST(event());
		expect(res.status).toBe(422);
		expect((await res.json()).message).toContain("didn't come back in a usable form");
	});

	it('refuses before any turn when the account may not spend', async () => {
		mockSpendBlock.mockResolvedValue(
			"You've used up your plan for this month. Add extra usage or upgrade on the Plan & Usage page."
		);
		const res = await POST(event());
		expect(res.status).toBe(422);
		expect((await res.json()).message).toContain('used up your plan');
		expect(mockRunTurn).not.toHaveBeenCalled();
	});

	it('still needs the thread to belong to this profile', async () => {
		const res = await POST(event('Carry on', { conversation_id: 5 }));
		expect(res.status).toBe(404);
		expect(mockRunTurn).not.toHaveBeenCalled();
	});
});
