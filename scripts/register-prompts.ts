/**
 * Register every prompt template in the Langfuse project this environment's
 * keys name, so each generation on this box links to the prompt version it ran
 * (planning/LANGFUSE.md § Prompt registry, in the ops repository).
 *
 * The deploy runs it on the box, from a one-off container of the new image,
 * before the new containers start. The box is the one place that can read its
 * own Langfuse keys: a host that registered for it would need a key of its own
 * into the box's project, which can read the box's traces too.
 *
 * Idempotent: a template whose version is registered is left alone, so a second
 * run creates nothing. Without keys it says so and exits 3.
 *
 *   node dist-scripts/register-prompts.mjs --message "deploy v1.2.3"
 */

import { registerAllPrompts } from '#lib/server/ai-chat/prompt-registry.ts';

if (!process.env.LANGFUSE_PUBLIC_KEY || !process.env.LANGFUSE_SECRET_KEY) {
	console.log('prompts: skipped, no Langfuse keys in this environment');
	process.exit(3);
}

const at = process.argv.indexOf('--message');
const message = at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : 'registered by hand';

const { created, existing } = await registerAllPrompts(message);
console.log(
	`prompts: ${created.length} registered${created.length ? ` (${created.join(', ')})` : ''}, ` +
		`${existing.length} already there`
);
