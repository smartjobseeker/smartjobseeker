/**
 * How text written for the applicant should read, said once for every prompt
 * that writes it (planning/PLAIN-WRITING.md in the ops repo).
 *
 * The applicant sends what these prompts write as their own: a letter, an
 * answer, a profile entry, a post. Text that reads as machine-written costs them
 * exactly where they least want it, so the tells a reader spots first are named
 * here rather than left to "sound like a real person", which a model agrees with
 * and then ignores.
 *
 * Only tells that hold for anyone. One person's dislikes ("taking", "let the
 * client") belong in their own "Writing style" directive, which reaches the same
 * prompts and wins where the two disagree: someone who likes em dashes keeps
 * them.
 *
 * Interpolated into the templates at module load, so a call's rendered prompt,
 * its fingerprint and Langfuse's copy all carry it whole. It must not contain a
 * `{{placeholder}}`: nothing would fill it. Plain punctuation here too, because
 * a model copies the register of the prompt it is given, and a rule against em
 * dashes written in em dashes argues with itself.
 */
export const PLAIN_WRITING = `How anything you write for the applicant reads. They send it as their own writing, and text that reads as machine-written costs them:
- Plain words they would use themselves. No buzzwords like "leveraged", "spearheaded", "streamlined", "seamless", "cutting-edge", "passionate about" or "results-driven", and no rating of their own work ("successfully", "impressive", "deep understanding").
- No em dashes. Use a comma, a colon or a full stop.
- No "such as" lists. Name the things themselves: "I built it in React and Node.js", not "using technologies such as React and Node.js".
- No "not just X, but Y" or "it's not X, it's Y", no lists of three out of habit, and no vague "from X to Y" spans.
- Say what happened and what changed, not how much it mattered.
- In another language, keep to the same rules with that language's own stock phrases.
- Where the applicant's own writing-style directive says otherwise, it wins.`;
