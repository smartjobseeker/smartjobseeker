/**
 * Which capabilities are live on a page, and on which rows.
 */
import type { ContextEntity } from '../generation-context';
import { rowsNamedInMessage } from '../profile-matching';
import type { Capability, CapabilityActor, LiveCapability, CapabilityTarget } from './types';
import { CAPABILITIES } from './registry';

/**
 * How many rows a capability will list before it narrows to what the message
 * named.
 *
 * Every other section prints its whole list, and should: twelve roles or
 * twenty-four languages cost a line each and buy the model the ability to name
 * any of them. Skills do not fit that shape — a working applicant has a hundred,
 * measured at 93 on the profile this was built against — and two verbs listing
 * them is most of the turn's capability budget spent on rows nobody asked about.
 *
 * Above the cap the list becomes: the rows this message names, or the head of
 * the list when it names none. Both are stated in the block, and a row outside
 * it is reachable the moment the user says its name — which is how someone asks
 * about a specific skill anyway.
 *
 * Twenty-five rather than a round fifty because a skill's label carries its
 * group to stay unique ("PostgreSQL — Tooling & Methodology"), so a row is ~35
 * characters and the list is the part of the block that scales with the
 * applicant. What the list is FOR is naming one row; the inventory the add verb
 * prints — every skill, grouped, at a third of the cost per name — is what
 * answers "what do they already have".
 */
export const TARGET_LIST_CAP = 25;

/**
 * Narrow a scope's declared capabilities to the ones that actually apply right
 * now. A capability that can't resolve (no job attached) or won't authorize (a
 * scraped job, someone else's application) drops silently — the assistant is
 * simply never told it could do that, rather than offering an edit that fails.
 */
export async function resolveCapabilities(
	declared: Capability[],
	entity: ContextEntity | null,
	actor: CapabilityActor,
	opts: { message?: string } = {}
): Promise<LiveCapability[]> {
	const live = await Promise.all(
		declared.map(async (capability): Promise<LiveCapability | null> => {
			const resolved = await resolveOne(capability, entity, actor, opts.message ?? '');
			return resolved ? withTranslations(resolved, actor) : null;
		})
	);
	return live.filter((c): c is LiveCapability => c !== null);
}

/**
 * The languages a live capability can write in and, on a list, what each row
 * already has in them. Asked after the targets are settled, so the notes are
 * for the rows actually printed; left off entirely where there is nothing to
 * say, which keeps the block of every untranslated profile as it was.
 */
async function withTranslations(
	live: LiveCapability,
	actor: CapabilityActor
): Promise<LiveCapability> {
	const def = CAPABILITIES[live.capability];
	if (!def.translations) return live;

	const { languages, notes } = await def.translations(live.targets, actor);
	if (languages.length === 0) return live;

	return {
		...live,
		languages,
		...(live.targets.length > 1 && Object.keys(notes).length > 0 ? { notes } : {})
	};
}

/** One declared capability, resolved and authorized for this turn, or null. */
async function resolveOne(
	capability: Capability,
	entity: ContextEntity | null,
	actor: CapabilityActor,
	message: string
): Promise<LiveCapability | null> {
	const def = CAPABILITIES[capability];

	// The page's own row wins. Only a page that names none asks for a list,
	// which is what keeps "biased to the page" true rather than aspirational.
	const target = await def.resolve(entity, actor);
	if (target) {
		if (!(await def.authorize(target, actor))) return null;
		return {
			capability,
			targets: [target],
			current: await def.current(target, actor, entity)
		};
	}

	if (!def.resolveMany) return null;

	const candidates = await def.resolveMany(entity, actor);
	const authorized = (
		await Promise.all(
			candidates.map(async (row) => ((await def.authorize(row, actor)) ? row : null))
		)
	).filter((row): row is CapabilityTarget => row !== null);
	if (authorized.length === 0) return null;

	const { targets, omitted } = fitTargets(authorized, message);

	// One row is the single-row case however it was reached — by URL, by
	// being the only one, or by being the only one the message named — so it
	// gets the values to diff against rather than a list of one.
	if (targets.length === 1) {
		return {
			capability,
			targets,
			current: await def.current(targets[0], actor, entity),
			...(omitted > 0 ? { omitted } : {})
		};
	}

	return { capability, targets, current: null, ...(omitted > 0 ? { omitted } : {}) };
}

/**
 * The rows worth printing, out of every row the capability could reach.
 *
 * Under the cap this is everything, unchanged, which is every section but one.
 * Over it, the message decides: the rows it names, or the head of the list when
 * it names none. The head rather than nothing, because a list is also how the
 * model learns what is THERE — asked what to add, it needs to see enough of the
 * section not to propose a duplicate, and the add verb's own state carries the
 * full set of labels for exactly that.
 */
function fitTargets(
	authorized: CapabilityTarget[],
	message: string
): { targets: CapabilityTarget[]; omitted: number } {
	if (authorized.length <= TARGET_LIST_CAP) return { targets: authorized, omitted: 0 };

	const named = rowsNamedInMessage(message, authorized);
	const targets = (named.length > 0 ? named : authorized).slice(0, TARGET_LIST_CAP);

	return { targets, omitted: authorized.length - targets.length };
}
