/**
 * "AI review" on a letter that already has a thread. Its prompt is the one a
 * first review uses, and a slot this path does not fill fails the call: that is
 * how reviewing every such letter came to fail.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let letterType = 'cover_letter';
const followup = vi.fn();

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			application_letters: {
				findFirst: async () => ({
					letter_type: letterType,
					content: 'Dear Acme,',
					application_id: 16,
					reply_to_record_id: null,
					application: { id: 16 }
				})
			},
			letter_versions: { findFirst: async () => ({ content: 'Dear Acme team,' }) }
		}
	}
}));
vi.mock('../entity-versions', async (importOriginal) => ({
	...(await importOriginal<typeof import('../entity-versions')>()),
	ensureBaselineVersion: vi.fn()
}));
vi.mock('../conversation-messages', () => ({ buildConversationMessages: async () => [] }));
vi.mock('#lib/server/texts/letter-email.ts', () => ({ replyToText: async () => '' }));
vi.mock('../entity-followup', async (importOriginal) => ({
	...(await importOriginal<typeof import('../entity-followup')>()),
	createEntityFollowup: (options: unknown) => followup(options)
}));

import { createApplicationLetterFollowup } from '../application-letter-followup';
import { promptTemplates } from '../prompt-templates';
import { promptVariables } from '../render-prompt';

/** Slots the generation itself fills: the profile and the evidence. */
const FILLED_LATER = [
	'data',
	'schema',
	'jobDetails',
	'jobDescription',
	'applicationActivity',
	'profileDirectives'
];

beforeEach(() => followup.mockReset().mockResolvedValue({ success: true }));

describe('a review in a letter’s thread', () => {
	it.each(['cover_letter', 'email', 'cheat_sheet'])(
		'fills every slot of its prompt for %s',
		async (type) => {
			letterType = type;
			await createApplicationLetterFollowup(3, 'Please review', false, false, 'review');
			const { promptType, customVariables } = followup.mock.calls[0][0];
			const template = promptTemplates[promptType as keyof typeof promptTemplates];
			const slots = [
				...promptVariables(template.system_prompt),
				...promptVariables(template.user_prompt)
			];
			expect(slots).toContain('additionalContext');
			expect(
				slots.filter((slot) => !(slot in customVariables) && !FILLED_LATER.includes(slot))
			).toEqual([]);
		}
	);
});
