/**
 * Paragraphs that many capability contracts carry word for word.
 *
 * The chat prints a contract next to its capability, one capability at a time,
 * so each contract has to stand on its own and these stay in it. The MCP server
 * lists every tool at once, and the same paragraph on thirty tools was 46,000
 * characters of a 320,000-character tool list (measured 2026-12-17, a write key
 * on a profile with one translation). So `mcp/tools.ts` takes them out of each
 * tool's description and says each once, in the server's instructions.
 *
 * That only works if the text here and the text in the contract are the same
 * string, which is why the contracts interpolate these rather than repeat them:
 * a paragraph reworded in one place and not the other would stay on every tool.
 * `mcp/__tests__/tools.test.ts` checks that none survives in a description.
 */

/** The rest of "You cannot change "tags" here." on a field the agent may not write. */
export const CANNOT_CHANGE_TAIL = ` If the user asks you to,
say so plainly and tell them where in the profile to do it themselves — do not
work around it by writing the value into another field.`;

/** On every profile add and edit. */
export const FIELDS_REPLACED_OUTRIGHT = `Each field is replaced outright, so send the complete new value, not a fragment
or a diff. A field you do not list keeps what it holds; a field with a null value
is cleared. Whatever you leave out of a new value is gone — a text you are adding
to comes back whole, with everything it already said still in it.`;

/** On every profile add and edit. */
export const NO_INVENTED_HISTORY = `Do not invent history, and do not lose any. Tightening how something is worded
is in scope; quietly dropping half of what it claimed is not, and neither is
adding a responsibility, a date or an employer the applicant has not told you
about.`;

/** On every profile add. "Listed below" is the chat's state block. */
export const CHECK_BEFORE_ADDING = `Check what they already have, listed below, before proposing one. Adding a
second copy of something already there is worse than not adding it: it is a
duplicate on every document, and they have to find and remove it.`;

/** On every tag_ verb. */
export const TAG_MEANINGS = `What each tag does:
- "resume", "cv" or "portfolio" (their public site): print it only there. "cv"
  on its own keeps it off the resume.
- The same with "!" in front: keep it off there. "!resume" prints it everywhere
  but the resume, and "!resume" with "!cv" is what hiding it does.
- The name of one of their versions: print it only on that version. With "!" in
  front: never on that version.

Only those tags are accepted. A version is checked against the versions they
have, because one that names nothing would silently drop the entry from every
document.`;

/** On every delete_ verb. */
export const DELETE_ONLY_WHEN_ASKED = `Ask only when they have said they want it deleted, not because it looks
outdated or weak to you. It always waits for their approval, and they confirm
it a second time before anything is deleted.`;

/** On every reorder_ verb. */
export const REORDER_ONLY_WHEN_ASKED = `Propose it only when they have asked for it: the order is theirs, set by hand.
It always waits for their approval, and they can undo it afterwards.`;

/** Every paragraph above, for the MCP server to take out of each description. */
export const REPEATED_CONTRACT_TEXT = [
	CANNOT_CHANGE_TAIL,
	FIELDS_REPLACED_OUTRIGHT,
	NO_INVENTED_HISTORY,
	CHECK_BEFORE_ADDING,
	TAG_MEANINGS,
	DELETE_ONLY_WHEN_ASKED,
	REORDER_ONLY_WHEN_ASKED
] as const;
