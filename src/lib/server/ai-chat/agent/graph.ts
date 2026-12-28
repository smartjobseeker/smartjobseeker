/**
 * The assistant's turn as a LangGraph graph (planning/ASSISTANT-AGENT.md
 * § The turn is the graph).
 *
 *   START → prepare → agent ⇄ tools → finish → END
 *
 * `prepare` is what the route did before the model: the thread, the page's
 * context and capabilities, the prompt, the turn's tool set. `agent` is one
 * model call with the tools bound, which returns tool calls or the reply.
 * `tools` runs every requested call through the turn's executor: a read
 * through the MCP read tools, a write into a buffered proposal with a
 * receipt. The loop ends when the model writes a reply, or at a cap, where
 * the model is told so in the last tool result and gets one more call that
 * cannot call again. A reply that claims a proposal or a read the turn does
 * not hold goes back to `agent` once with a note (unfoundedClaim). `finish`
 * is what
 * the route did after the model: the
 * exchange and the cards stored, the direct-log gate, the scores, the
 * payload. A turn that fails anywhere stores nothing.
 *
 * The nodes do their I/O through `AssistantTurnDeps`, so the loop and its caps
 * are tested with a scripted model (__tests__/graph.test.ts); turn.ts is the
 * real implementation. No checkpointer: the thread is the record, and the
 * interrupt is reserved for the first multi-step task (the plan, § Reserved).
 */
import { dispatchCustomEvent } from '@langchain/core/callbacks/dispatch';
import {
	Annotation,
	END,
	type LangGraphRunnableConfig,
	START,
	StateGraph
} from '@langchain/langgraph';
import type {
	ChatMessage,
	CompletionResult,
	ToolCall,
	ToolDefinition
} from '#lib/server/llm/index.ts';
import type { ReadRecord } from '#lib/server/documents/retrieval-record.ts';
import { isReadTool } from '#lib/server/mcp/tools.ts';
import { traced } from '#lib/server/monitoring/langgraph.ts';
import { glance, traceStep } from '#lib/server/monitoring/telemetry.ts';
import { describeToolCall, TURN_EVENT, type TurnEvent, type TurnNode } from './events';
import type { ExecutedCall } from './executor';
import type { StoredProposal } from './proposals';

/**
 * Model calls per turn. The spike's longest honest turn took three: read the
 * log, read the entry, reply. The fourth is the reply a turn that is still
 * calling is held to.
 */
export const MAX_ROUNDS = 4;
/** Tool calls per turn, over every round: two subjects are two calls, a list and a read two more. */
export const MAX_TOOL_CALLS = 12;
/**
 * Characters of read results per turn: three slices and change, about 5,000
 * tokens on top of the 26,000 the prompt is, paid again on every round after.
 */
export const MAX_READ_CHARS = 20_000;
/** prepare, then agent and tools per round, then finish, with room to spare. */
const RECURSION_LIMIT = 2 * MAX_ROUNDS + 4;

/** What `prepare` hands the rest of the turn. The real one carries more (turn.ts). */
export interface Prepared {
	/** The system prompt, rendered. */
	system: string;
	/** The prior turns of the thread, as messages. */
	history: ChatMessage[];
	/** The user's message, as the prompt renders it. */
	user: string;
	tools: ToolDefinition[];
	execute(call: ToolCall): Promise<ExecutedCall>;
}

export interface ModelCall {
	messages: ChatMessage[];
	round: number;
	/** 'none' on the round that has to be the reply. */
	toolChoice: 'auto' | 'none';
	/** The turn's first row, which a later round's row counts under. */
	firstAiChatId: number | null;
}

export interface ModelAnswer {
	result: CompletionResult;
	/** The row the call was recorded on. */
	aiChatId: number;
}

/** A proposal, and the row of the model call that made it, which its scores go on. */
export interface Proposed {
	proposal: StoredProposal;
	aiChatId: number;
}

export interface Finished {
	reply: string;
	proposed: Proposed[];
	reads: ReadRecord[];
	/** One per model call, the first the turn's own. */
	aiChatIds: number[];
	rounds: number;
	/** The cap that ended the loop, when one did. */
	capped: string | null;
	messages: ChatMessage[];
}

export interface AssistantTurnDeps<Input, Outcome, P extends Prepared = Prepared> {
	prepare(input: Input): Promise<P>;
	callModel(prepared: P, call: ModelCall): Promise<ModelAnswer>;
	finish(input: Input, prepared: P, finished: Finished): Promise<Outcome>;
}

const last = <T>(_: T, value: T) => value;
const concat = <T>(previous: T[], added: T[]) => previous.concat(added);

export const AssistantTurnState = Annotation.Root({
	input: Annotation<unknown>,
	prepared: Annotation<Prepared | null>({ reducer: last, default: () => null }),
	/** The conversation as the model sees it: system, the thread, the message, then the rounds. */
	messages: Annotation<ChatMessage[]>({ reducer: concat, default: () => [] }),
	round: Annotation<number>({ reducer: last, default: () => 0 }),
	calls: Annotation<number>({
		reducer: (sum: number, added: number) => sum + added,
		default: () => 0
	}),
	readChars: Annotation<number>({
		reducer: (sum: number, added: number) => sum + added,
		default: () => 0
	}),
	reads: Annotation<ReadRecord[]>({ reducer: concat, default: () => [] }),
	proposed: Annotation<Proposed[]>({ reducer: concat, default: () => [] }),
	aiChatIds: Annotation<number[]>({ reducer: concat, default: () => [] }),
	/** The calls the last model call asked for, for `tools` to run. */
	pending: Annotation<ToolCall[]>({ reducer: last, default: () => [] }),
	capped: Annotation<string | null>({ reducer: last, default: () => null }),
	/** Whether the model has been sent back once for a reply that claimed a proposal or a read it never made. */
	corrected: Annotation<boolean>({ reducer: last, default: () => false }),
	reply: Annotation<string | null>({ reducer: last, default: () => null }),
	outcome: Annotation<unknown>({ reducer: last, default: () => null })
});

export type TurnState = typeof AssistantTurnState.State;
/** What a node returns: plain values, which the reducers fold in. */
type TurnUpdate = Partial<TurnState>;

/** What the model is told in the last tool result when the turn cannot read any further. */
export function capNote(reason: string): string {
	return (
		`[This turn's reading is spent (${reason}). Answer now from what you have; ` +
		`you cannot call another tool on this turn.]`
	);
}

/**
 * Whether a reply says a change was proposed, set or recorded. The trial's
 * third live check (planning/ASSISTANT-AGENT.md § Phase 6) got "I've proposed
 * an update to the job details ... You'll see the change proposed below for
 * you to approve" from a round that made no tool call: the receipt's wording,
 * learned from the prompt, with nothing behind it, and the worst reply a turn
 * can give, since the user then waits for a card that never comes. English
 * only, like the prompt; a false hit costs one more model call and nothing
 * else, because the note below tells the model what to do either way.
 */
export function claimsProposal(text: string): boolean {
	return (
		/\bI(?:['’]ve| have)? (?:proposed|put forward|drafted|prepared|set up|queued|submitted|recorded|logged|added|updated|changed|set|applied|made)\b/i.test(
			text
		) ||
		/\b(?:proposal|change|update|card)s? (?:is |are )?(?:now )?(?:ready|waiting|below|under (?:my|this) reply)\b/i.test(
			text
		) ||
		/\bfor you to (?:approve|review|apply)\b/i.test(text) ||
		/\byou(?:['’]ll| will) see (?:the|a|it|them|this)\b/i.test(text)
	);
}

/** What the model is told, as the user, when its reply claimed a proposal the turn does not hold. */
export const UNPROPOSED_NOTE =
	'[Nothing was proposed on this turn: you made no tool call, so no card will appear under ' +
	'your reply. If the user asked for a change, call the tool for it now. Otherwise write your ' +
	'reply again without saying that anything was proposed, set, changed or recorded.]';

/**
 * Whether a reply says the model read, reviewed or searched the record, or
 * that something is not in it. The trial's first live check asked what an
 * interviewer had said: one turn answered "I've looked through all the notes
 * and messages on file for that one, and I can't see any mention of funding",
 * another "I've just reviewed the transcripts ... he explained that SOUS is
 * currently bootstrapped and profitable", and neither had read a thing. The
 * first is the "can't see" reply the plan set out to remove, the second is
 * invented history. Same handling as the proposal claim: back once with the
 * note, which also covers the honest case where what it describes is printed
 * in the prompt.
 */
export function claimsRead(text: string): boolean {
	return (
		/\bI(?:['’]ve| have)? (?:just )?(?:reviewed|read|re-read|looked (?:at|through|into|over)|gone through|went through|checked|searched|pulled up|opened|dug into)\b[^.]{0,80}?\b(?:transcript|note|entr(?:y|ies)|log|record|message|email|application|document|history|timeline)s?\b/i.test(
			text
		) ||
		/\bI (?:can(?:['’])?t|cannot|don(?:['’])?t|do not|couldn(?:['’])?t|could not) (?:see|find)\b/i.test(
			text
		) ||
		/\bthere(?:['’]s| is| are)? (?:no|nothing) (?:mention|record|note|trace)\b/i.test(text)
	);
}

/** What the model is told, as the user, when its reply claimed a read the turn never made. */
export const UNREAD_NOTE =
	'[You read nothing with a tool on this turn. If what you describe is printed in this prompt, ' +
	'write your reply again as it was. Otherwise read it now, with read_application for an ' +
	"application's log and read_activity_entry for an entry's words, or say plainly that you have " +
	'not read it.]';

/** The note a reply earns when it claims what the turn does not hold, or null when it claims nothing. */
export function unfoundedClaim(state: TurnState, text: string): string | null {
	if (state.proposed.length === 0 && claimsProposal(text)) return UNPROPOSED_NOTE;
	if (state.reads.length === 0 && claimsRead(text)) return UNREAD_NOTE;
	return null;
}

function preparedOf<P extends Prepared>(state: TurnState): P {
	if (!state.prepared) throw new Error('The turn was not prepared');
	return state.prepared as P;
}

/**
 * A tool event for whoever is streaming the turn (streamAssistantTurn). A
 * turn run with `invoke` has nobody listening, which is fine; a node run
 * outside any run manager would have nowhere to dispatch to, and that is
 * fine too.
 */
async function emit(config: LangGraphRunnableConfig, event: TurnEvent): Promise<void> {
	try {
		await dispatchCustomEvent(TURN_EVENT, event, config);
	} catch {
		// No run to dispatch under: nothing is listening.
	}
}

/** Where a sliced read ended, from the line it prints when there is more. */
function offsetEndOf(content: string): number | undefined {
	const match = content.match(/Call again with offset (\d+)/);
	return match ? Number(match[1]) : undefined;
}

export function buildAssistantTurnGraph<Input, Outcome, P extends Prepared>(
	deps: AssistantTurnDeps<Input, Outcome, P>
) {
	const prepare = async (state: TurnState): Promise<TurnUpdate> => {
		const prepared = await deps.prepare(state.input as Input);
		return {
			prepared,
			messages: [
				{ role: 'system', content: prepared.system },
				...prepared.history,
				{ role: 'user', content: prepared.user }
			]
		};
	};

	const agent = async (state: TurnState): Promise<TurnUpdate> => {
		const prepared = preparedOf<P>(state);
		const round = state.round + 1;
		// The last round, or a cap reached in the one before: the model was told
		// so in the last tool result, and this call cannot call again.
		const toolChoice = round >= MAX_ROUNDS || state.capped ? 'none' : 'auto';
		const { result, aiChatId } = await deps.callModel(prepared, {
			messages: state.messages,
			round,
			toolChoice,
			firstAiChatId: state.aiChatIds[0] ?? null
		});
		const calls = result.toolCalls ?? [];
		if (calls.length === 0 || toolChoice === 'none') {
			// A reply that says a change was proposed, or something was read, from
			// a turn holding no such thing, goes back once with the note: the model
			// then makes the call it skipped or rewrites the reply without the
			// claim. Not on a round that could not call, where the reply is what
			// it is.
			const note =
				toolChoice === 'auto' && !state.corrected ? unfoundedClaim(state, result.content) : null;
			if (note) {
				return {
					round,
					aiChatIds: [aiChatId],
					pending: [],
					corrected: true,
					messages: [
						{ role: 'assistant', content: result.content },
						{ role: 'user', content: note }
					]
				};
			}
			return { round, aiChatIds: [aiChatId], pending: [], reply: result.content };
		}
		// Text beside the calls is discarded, from the reply and from the
		// history alike: replayed next to its call, it had the model make the
		// same call again every round (the spike, planning/ASSISTANT-AGENT.md
		// § The spike, Result). The reply is the text of the call that made none.
		return {
			round,
			aiChatIds: [aiChatId],
			pending: calls,
			messages: [
				{ role: 'assistant', content: '', toolCalls: calls, providerData: result.providerData }
			]
		};
	};

	const tools = async (state: TurnState, config: LangGraphRunnableConfig): Promise<TurnUpdate> => {
		const prepared = preparedOf<P>(state);
		const round = state.round;
		const rowOfThisRound = state.aiChatIds[state.aiChatIds.length - 1];
		// A round runs what the turn's budget has room for. One answer can ask
		// for any number of calls at once, so the cap is held here and not only
		// between rounds; a call left out is answered too, since the provider
		// wants an answer to every call it made.
		const room = Math.max(MAX_TOOL_CALLS - state.calls, 0);
		const run = state.pending.slice(0, room);
		const left = state.pending.slice(room);
		// Every call that runs, in parallel, each announced to the panel as it
		// starts and as it ends. A read is a tool observation of its own; a write
		// traces itself as the proposal it becomes (proposals.ts).
		for (const call of run) {
			await emit(config, {
				type: 'tool',
				name: call.name,
				label: describeToolCall(call),
				status: 'started'
			});
		}
		const executed = await Promise.all(
			run.map(async (call) => {
				const done = isReadTool(call.name)
					? await traceStep(
							call.name,
							'tool',
							() => prepared.execute(call),
							(done) => ({
								input: call.args,
								output: { chars: done.chars, cut: done.cut, fromMemo: done.fromMemo },
								...(done.isError
									? { level: 'WARNING', statusMessage: glance(done.content, 200) }
									: {})
							})
						)
					: await prepared.execute(call);
				await emit(config, {
					type: 'tool',
					name: call.name,
					label: describeToolCall(call),
					status: done.isError ? 'refused' : 'done'
				});
				return done;
			})
		);

		// A round's calls run at once, so their size is only known now. What is
		// past the turn's budget is left out here, or one answer with twelve reads
		// in it puts more than three times the budget in the context (SEC-048).
		let read = state.readChars;
		for (const done of executed) {
			if (done.kind !== 'read' || done.fromMemo || done.isError) continue;
			if (read >= MAX_READ_CHARS) {
				done.content = `Not shown: this turn's budget of ${MAX_READ_CHARS.toLocaleString('en-US')} characters is spent.`;
				done.isError = true;
				continue;
			}
			read += done.content.length;
		}

		const reads: ReadRecord[] = executed
			.filter((done) => done.kind === 'read')
			.map((done) => ({
				tool: done.call.name,
				args: done.call.args,
				chars: done.chars,
				...(offsetEndOf(done.content) !== undefined
					? { offsetEnd: offsetEndOf(done.content) }
					: {}),
				ms: done.ms,
				round,
				ok: !done.isError,
				...(done.fromMemo ? { fromMemo: true } : {})
			}));
		const proposed: Proposed[] = executed
			.filter((done) => done.proposal && !done.fromMemo)
			.map((done) => ({ proposal: done.proposal!, aiChatId: rowOfThisRound }));
		// What this round adds to the context: a memo hit repeats nothing.
		const chars = executed.reduce(
			(sum, done) => sum + (done.kind === 'read' && !done.fromMemo ? done.content.length : 0),
			0
		);
		const calls = state.calls + executed.length;
		const readChars = state.readChars + chars;
		const capped =
			round >= MAX_ROUNDS - 1
				? 'the last round'
				: calls >= MAX_TOOL_CALLS || left.length > 0
					? `${MAX_TOOL_CALLS} tool calls`
					: readChars >= MAX_READ_CHARS
						? `${MAX_READ_CHARS.toLocaleString('en-US')} characters read`
						: null;

		const answered: ChatMessage[] = executed.map((done) => ({
			role: 'tool',
			toolCallId: done.call.id,
			name: done.call.name,
			content: done.content,
			isError: done.isError
		}));
		const refused: ChatMessage[] = left.map((call) => ({
			role: 'tool',
			toolCallId: call.id,
			name: call.name,
			content: `Not run: this turn's budget of ${MAX_TOOL_CALLS} tool calls is spent.`,
			isError: true
		}));
		const messages = [...answered, ...refused];
		// The cap, told in the last result of the round.
		if (capped && messages.length > 0) {
			const lastMessage = messages[messages.length - 1] as Extract<ChatMessage, { role: 'tool' }>;
			lastMessage.content = `${lastMessage.content}\n\n${capNote(capped)}`;
		}
		return {
			messages,
			calls: executed.length,
			readChars: chars,
			reads,
			proposed,
			capped,
			pending: []
		};
	};

	const finish = async (state: TurnState): Promise<TurnUpdate> => {
		const prepared = preparedOf<P>(state);
		if (!state.reply?.trim()) throw new Error('The assistant wrote no reply.');
		const outcome = await deps.finish(state.input as Input, prepared, {
			reply: state.reply,
			proposed: state.proposed,
			reads: state.reads,
			aiChatIds: state.aiChatIds,
			rounds: state.round,
			capped: state.capped,
			messages: state.messages
		});
		return { outcome };
	};

	return (
		new StateGraph(AssistantTurnState)
			.addNode(
				'prepare',
				traced('prepare', 'span', prepare, {
					describe: (update) => ({
						output: {
							tools: update.prepared?.tools.map((tool) => tool.name),
							history: update.prepared?.history.length
						}
					})
				})
			)
			.addNode(
				'agent',
				traced('agent', 'span', agent, {
					describe: (update) => ({
						output: {
							round: update.round,
							calls: update.pending?.map((call) => call.name) ?? [],
							...(update.corrected ? { corrected: true } : {}),
							...(update.reply ? { reply: glance(update.reply) } : {})
						}
					})
				})
			)
			.addNode(
				'tools',
				traced('tools', 'span', tools, {
					describe: (update) => ({
						output: {
							reads: update.reads?.map((read) => `${read.tool} ${read.chars}`),
							proposed: update.proposed?.map((p) => p.proposal.capability),
							capped: update.capped
						}
					})
				})
			)
			.addNode(
				'finish',
				traced('finish', 'span', finish, { describe: () => ({ output: 'stored' }) })
			)
			.addEdge(START, 'prepare')
			.addEdge('prepare', 'agent')
			// Calls to run, or a reply; a corrected round has neither and goes again.
			.addConditionalEdges(
				'agent',
				(state) => (state.pending.length > 0 ? 'tools' : state.reply === null ? 'agent' : 'finish'),
				['tools', 'agent', 'finish']
			)
			.addEdge('tools', 'agent')
			.addEdge('finish', END)
			.compile()
	);
}

/** One turn, start to finish, as the route runs it without a stream. */
export async function runAssistantTurn<Input, Outcome, P extends Prepared>(
	deps: AssistantTurnDeps<Input, Outcome, P>,
	input: Input
): Promise<Outcome> {
	const graph = buildAssistantTurnGraph(deps);
	const final = await graph.invoke({ input }, { recursionLimit: RECURSION_LIMIT });
	return final.outcome as Outcome;
}

const NODES = new Set<string>(['prepare', 'agent', 'tools', 'finish']);

/**
 * One turn, with each node's start and each tool call told to `onEvent` as it
 * happens, from the graph's own event stream (planning/ASSISTANT-AGENT.md
 * § Streaming). The reply is not streamed by the token: the provider layer's
 * call stays an invoke, and the outcome is handed back whole.
 */
export async function streamAssistantTurn<Input, Outcome, P extends Prepared>(
	deps: AssistantTurnDeps<Input, Outcome, P>,
	input: Input,
	onEvent: (event: TurnEvent) => void
): Promise<Outcome> {
	const graph = buildAssistantTurnGraph(deps);
	let outcome: Outcome | undefined;
	let finished = false;
	for await (const event of graph.streamEvents(
		{ input },
		{ version: 'v2', recursionLimit: RECURSION_LIMIT }
	)) {
		const node = event.metadata?.langgraph_node as string | undefined;
		if (event.event === 'on_chain_start' && node && event.name === node && NODES.has(node)) {
			onEvent({ type: 'step', node: node as TurnNode });
		} else if (event.event === 'on_custom_event' && event.name === TURN_EVENT) {
			onEvent(event.data as TurnEvent);
		} else if (event.event === 'on_chain_end' && node === 'finish' && event.name === 'finish') {
			outcome = (event.data?.output as { outcome?: Outcome } | undefined)?.outcome;
			finished = true;
		}
	}
	if (!finished) throw new Error('The turn ended without finishing.');
	return outcome as Outcome;
}
