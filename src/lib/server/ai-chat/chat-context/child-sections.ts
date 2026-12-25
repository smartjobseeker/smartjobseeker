/**
 * Which child sections come along with the one a page is about, and in what order.
 */
import type { Capability } from '../capabilities';
import type { CapabilityRecord } from '../capability-record';
import {
	PROFILE_RESOURCE_NAMES,
	PROFILE_RESOURCES,
	type ProfileResourceName
} from '#lib/server/profile/resources.ts';
import { type ProfileCapability, resourceForCapability } from '../profile-capabilities';
import type { RouteScope } from './scopes';

/**
 * A route's capabilities split into what it must offer and what it can drop.
 *
 * A detail page is *about* one row, and that row's section is the promise the
 * page makes — dropping it would be the failure this whole layer exists to
 * avoid. What hangs off it is a different matter. A role's page also carries its
 * projects, achievements and technologies, and on a busy role those are four
 * more sections' worth of contract on every turn: measured at 30,420 characters
 * against a 22,000 budget for the heaviest role on the dev profile, where the
 * role's own three verbs are 8,572 of it. So they are offered while they fit and
 * given up whole when they do not, exactly as a matched section is.
 *
 * A LIST page has no subject, so nothing here is optional on one: /profile/skills
 * grants skills and their groups, both of which are what that page IS. That is
 * also what keeps this from changing anything that existed before the child
 * collections — every route that had capabilities before has the same ones in
 * `subject` now.
 *
 * Grouped by section rather than by verb, because a section's verbs are one
 * offer: admitting the edit without the add would leave the model able to
 * correct a project and not to add one, for a reason no prompt states.
 */
export function tieredCapabilities(scope: RouteScope): {
	subject: Capability[];
	children: Capability[][];
} {
	const declared = scope.capabilities ?? [];
	if (!scope.entity || scope.entity === 'job' || scope.entity === 'application') {
		return { subject: declared, children: [] };
	}

	const subject: Capability[] = [];
	const bySection = new Map<ProfileResourceName, Capability[]>();

	for (const capability of declared) {
		// Split at the FIRST underscore, not by suffix: `edit_work_experience` and
		// `edit_work_experience_project` are two sections whose names are a prefix
		// of each other, and a suffix test on them answers by declaration order.
		const section = resourceForCapability(capability as ProfileCapability);
		if (!(section in PROFILE_RESOURCES) || section === scope.entity) {
			subject.push(capability);
			continue;
		}
		bySection.set(section, [...(bySection.get(section) ?? []), capability]);
	}

	// Declaration order, which is where the ordering decision lives: it is what
	// decides which children survive a budget that cannot hold them all, and
	// PROFILE_RESOURCES lists them most useful first for that reason. The
	// conversation can overrule it; see `namedChildrenFirst`.
	return {
		subject,
		children: PROFILE_RESOURCE_NAMES.flatMap((name) => {
			const group = bySection.get(name);
			return group ? [group] : [];
		})
	};
}

/**
 * What a child collection is called on its parent's page: the last word of its
 * label, so "achievement" for a role's achievements and "technology" for a
 * role's technologies.
 *
 * Not the section matcher's terms. Those are built to tell sections apart
 * across the whole profile, so they insist on "role achievement", and nobody on
 * a role's page says that: they say "the achievements" or "this bullet". On the
 * page the parent is already given, and the bare noun is enough. Two children
 * that end in the same word ("technology", for a role's and for its projects')
 * are both named by it, which is the right answer to a message that does not
 * say which.
 */
function childNouns(resource: ProfileResourceName): string[] {
	const noun = PROFILE_RESOURCES[resource].label.trim().split(/\s+/).at(-1)?.toLowerCase() ?? '';
	if (!noun) return [];
	// The plurals people write: achievements, projects, technologies, skills.
	const plural = noun.endsWith('y') ? `${noun.slice(0, -1)}ies` : `${noun}s`;
	return [noun, plural];
}

/**
 * The page's child collections with the ones the conversation names moved to
 * the front, newest mention first, the rest in declaration order behind them.
 *
 * The declaration order is a guess at what a page is visited for, and on a busy
 * role the budget holds only some of the children. A guess has to give way to
 * what the user said: a conversation about rewording a CV bullet was offered
 * the role's projects instead, and the assistant, holding no tool for the
 * bullet, sent the user to the page they were already on.
 *
 * Only a reorder. A child that is not named is still offered while it fits, and
 * nothing the page does not grant is added; the section matcher does that for
 * the rest of the profile.
 */
export function namedChildrenFirst(children: Capability[][], messages: string[]): Capability[][] {
	const normalized = messages.map((m) => ` ${m.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `);
	const lastMention = (group: Capability[]): number => {
		const nouns = childNouns(resourceForCapability(group[0] as ProfileCapability));
		for (let i = normalized.length - 1; i >= 0; i--) {
			if (nouns.some((noun) => normalized[i].includes(` ${noun} `))) return i;
		}
		return -1;
	};

	const ranked = children.map((group, order) => ({ group, order, at: lastMention(group) }));
	return ranked
		.sort((a, b) => {
			if ((a.at === -1) !== (b.at === -1)) return a.at === -1 ? 1 : -1;
			return b.at - a.at || a.order - b.order;
		})
		.map(({ group }) => group);
}

/**
 * The child collections a turn could not offer, as a line for the model.
 *
 * Without it the model sees a section it has no tool for, finds it in the
 * profile manifest ("Role achievements. On their Work experience page."), and
 * does what that list tells it to: sends the user to that page, which on a role
 * page is the one they are on. The section is on this page; it lost a budget
 * race this turn, and naming it brings it in next turn (`namedChildrenFirst`).
 * Saying so is the honest answer, and the useful one.
 *
 * Only the children. A matched section that did not fit is elsewhere in the
 * profile, and the manifest's pointer is right for it.
 */
export function droppedChildrenNote(record: CapabilityRecord): string {
	const dropped = new Set<ProfileResourceName>();
	const admitted = new Set<ProfileResourceName>();
	for (const entry of record.entries) {
		if (entry.tier !== 'child' || entry.capability.startsWith('show_')) continue;
		const section = resourceForCapability(entry.capability as ProfileCapability);
		(entry.admitted ? admitted : dropped).add(section);
	}
	const names = [...dropped]
		.filter((section) => !admitted.has(section))
		.map((section) => PROFILE_RESOURCES[section].title.toLowerCase());
	if (names.length === 0) return '';

	return (
		`Also on this page, but not among your tools this turn because they did not fit: ` +
		`${names.join(', ')}. They are edited right here, so never send the user to another ` +
		`page for them. When the user wants one changed, write the new wording in your reply, ` +
		`and say you could not propose it this turn and that a message naming it (for instance ` +
		`"change that achievement") lets you.`
	);
}
