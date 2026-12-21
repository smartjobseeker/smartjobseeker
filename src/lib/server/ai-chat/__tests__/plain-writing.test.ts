/**
 * The plain-writing block reaches every prompt that writes text for the
 * applicant, and those prompts do not undo it in their own register
 * (planning/PLAIN-WRITING.md in the ops repo).
 */

import { describe, expect, it } from 'vitest';
import { instructionsFor } from '#lib/server/mcp/tools.ts';
import { PLAIN_WRITING } from '../plain-writing';
import { promptTemplates } from '../prompt-templates';

/** Every template that writes text the applicant sends or keeps on their profile. */
const WRITING_TEMPLATES = [
	'personal_agent_chat_agent',
	'personal_agent_chat',
	'personal_agent_chat_capable',
	'answer_application_question',
	'write_or_advise_application_question',
	'revise_application_question',
	'followup_application_question',
	'write_cover_letter',
	'write_or_advise_cover_letter',
	'followup_letter',
	'write_cheat_sheet',
	'write_or_advise_cheat_sheet',
	'write_email',
	'write_or_advise_email',
	'write_star_story',
	'write_or_advise_star_story',
	'followup_star_story',
	'write_prep_sheet',
	'write_or_advise_prep_sheet',
	'followup_prep_sheet',
	'write_or_advise_post',
	'followup_post',
	'propose_project_from_code',
	'write_achievement_from_answer',
	'write_project_from_interview'
];

/**
 * Templates whose names look like writing and are not, each with the reason.
 * A new `write_`, `revise_`, `answer_` or `followup_` template has to be placed
 * in one list or the other.
 */
const NOT_WRITING: Record<string, string> = {
	followup: 'the generic refinement of an earlier answer; it carries that prompt whole'
};

describe('plain writing', () => {
	it('is in every template that writes for the applicant', () => {
		for (const key of WRITING_TEMPLATES) {
			expect(promptTemplates[key], key).toBeDefined();
			expect(promptTemplates[key].system_prompt, key).toContain(PLAIN_WRITING);
		}
	});

	it('leaves no writing template unplaced', () => {
		const looksLikeWriting = Object.keys(promptTemplates).filter((key) =>
			/^(write_|revise_|answer_|followup)/.test(key)
		);
		for (const key of looksLikeWriting) {
			expect(WRITING_TEMPLATES.includes(key) || key in NOT_WRITING, key).toBe(true);
		}
	});

	it('is not argued with by the prompts that carry it', () => {
		// A model copies the register of the prompt it is given: a rule against em
		// dashes in a prompt written in them is a rule it sees broken. The rule's
		// own line quotes "such as" to forbid it, and is the one place it may stand.
		const own = PLAIN_WRITING.replace(/^- No "such as" lists\..*$/m, '');
		expect(own).not.toContain('—');
		expect(own).not.toMatch(/such as/i);
		for (const key of WRITING_TEMPLATES) {
			const { system_prompt, user_prompt } = promptTemplates[key];
			const prompt = `${system_prompt}\n${user_prompt}`.replace(PLAIN_WRITING, '');
			expect(prompt, key).not.toContain('—');
			expect(prompt, key).not.toMatch(/such as/i);
		}
	});

	it('has no placeholder for a render to leave unfilled', () => {
		expect(PLAIN_WRITING).not.toMatch(/\{\{|\$\{/);
	});

	it('reaches an outside agent through the MCP instructions, whatever the key may do', () => {
		for (const scope of ['read', 'write'] as const) {
			expect(instructionsFor('documents', scope), scope).toContain(PLAIN_WRITING);
		}
	});
});
