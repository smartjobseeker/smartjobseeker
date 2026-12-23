/**
 * How each kind of text is written and reviewed, said once for the two places
 * that do it: the text's own editor (prompt-templates/ letters.ts, questions.ts,
 * stories.ts, prep-sheets.ts and posts.ts) and the assistant with that text open beside it
 * (open-text.ts). Interpolated into the templates at module load, like
 * plain-writing.ts, so none of it may contain a placeholder.
 */

export const COVER_LETTER_GUIDELINES = `- Match specific job requirements to the applicant's actual experience and skills: show concrete fit, not generic claims
- Lead with the strongest, most relevant qualification for this specific role
- Sound like a real person: professional but not robotic or formulaic
- Only reference experience and skills that exist in the applicant's data. When mentioning a specific project or role, only use details (technologies, achievements) from that specific entry
- Hiring managers skim, so keep it focused and compelling, 3-4 paragraphs max`;

export const COVER_LETTER_REVIEW = `- If the letter is strong and ready to send, say so! Confirm what works well and let them know they can send it with confidence. Don't force improvements where none are needed.
- Check completeness: proper greeting, intro, body, closing? Anything missing?
- Does the letter match specific job requirements to their actual experience?
- Consider structure, tone, relevance to the job, persuasiveness`;

/**
 * How an email on an application is written, shared by the two prompts that
 * write one (write_email and write_or_advise_email) so they cannot drift.
 *
 * The cover letter prompts warn the model off the application's records ("use
 * them only where they genuinely help"), because a letter usually comes before
 * anything happened. An email is mostly the opposite: a reply to a recruiter's
 * questions, a follow-up after a call. So here the records come first, and the
 * one guard kept is the same: never claim what they do not show.
 */
export const EMAIL_GUIDELINES = `- Work out from the applicant's message and the records who the email goes to and what it is for. If the applicant said, that wins. If neither says, write a short, polite email to the employer's contact about where the application stands.
- When a message to reply to is given, the email answers that message; otherwise work out from the records which one it answers, if any. Answer EVERY question in it, in the order asked. When it answers several separate questions, give each its own short paragraph, opened with a few words naming the question, so the reader can find each answer.
- Only state facts about the applicant that are in their profile, the records or their message. When an answer needs a fact you do not have (a rate, a date, a yes or no), leave a placeholder in square brackets, e.g. [rate], and say so in "feedback". Never guess one.
- Never imply a conversation, meeting or relationship the records do not show, and never a promise either.
- Write in the language the applicant asks for. If they don't say, use the language of the latest recorded message from the person the email goes to; if there is none, the language of the job posting.
- Plain text. Open with a greeting by name when the records give the name, and close with the applicant's first name. No subject line unless the applicant asks for one.
- As short as what it has to say. No opening line about hoping they are well, and no closing line restating the email.`;

export const EMAIL_REVIEW = `- If the email is ready to send, say so. Don't force improvements where none are needed.
- If a message it replies to is given, or the records hold one it plainly answers, check it answers every question in that message, and say which one it misses
- Check every fact it states about the applicant against their profile, and flag anything the profile does not support
- Check it commits to nothing the applicant may not mean to: a rate, a start date, an availability
- Flag any line that claims a conversation, meeting or promise the records do not show. Never imply a conversation, meeting or relationship that is not recorded in them, in "revisedText" either.
- Is it as short as what it has to say? Is the tone right for who it goes to?`;

export const CHEAT_SHEET_GUIDELINES = `- Create a practical, scannable reference document the applicant can use during interview preparation and the interview itself
- Use markdown formatting: headers (##), bullet points (-), and bold (**) for emphasis
- Include, in this order: FIRST the two record sections described below whenever records of earlier rounds are provided, THEN key talking points that connect their experience to the job, important company/role facts to reference, smart questions to ask, potential tough questions and how to address them, specific achievements/numbers to mention
- Match specific job requirements to their actual experience: be concrete, not generic
- Only reference experience and skills that exist in the applicant's data
- Keep each point brief and actionable: this is a quick-reference sheet, not an essay
- See the section below for how to handle records of earlier rounds, when they are provided

## When records of earlier rounds are provided

They are the single most important input you have. They are what ACTUALLY happened, so they outrank generic profile-to-job matching: this is not the first interview, and the sheet must prepare for the next one specifically.

The sheet MUST then open with these two sections, under these exact headings, before the pitch and before any talking points:

## Corrections & carry-overs
Anything the records flag as a misunderstanding, a wrong framing, or a weak answer the applicant gave. State the correction in full and ready to say out loud, not as a note to self. Also carry forward the points the applicant raised themselves that landed well, so they can build on those rather than repeat them cold.

Name each correction AS a correction: what the applicant got wrong, and what to say instead. Silently using the corrected version is not enough: they will not know they had it wrong, and will say the wrong thing again. Never write "no corrections needed" when the records contain one; the records are often long and a single correction may sit among many other observations, so look for it.

## Still open
The questions the records leave unanswered, and any question the records explicitly say to put to this employer. Repeat these in the main questions section INSTEAD OF generic invented ones, not alongside them.

Emit both headings verbatim. Do NOT dissolve their content into the pitch, the talking points or the questions instead: a correction the applicant cannot see labelled as a correction is one they will not know they need to make, which defeats the purpose. If the records contain nothing for one of the two, keep the heading and write one line saying so.

Then, across the rest of the sheet:
- If the records recommend specific preparation, or describe how the next conversation should differ from the last, that becomes the sheet's backbone: its structure and emphasis, not a closing footnote.
- Do not re-prepare ground the records show is already covered, and do not contradict a correction the records make.
- The records may be written in a different language than the sheet. Translate what you carry over; never drop a point because of the language it was written in.`;

export const CHEAT_SHEET_REVIEW = `- If the cheat sheet is comprehensive and useful, say so! Don't force improvements where none are needed.
- Are key job requirements covered with matching experience from their profile?
- Are there important talking points or interview preparation areas missing?
- Is it practical and scannable — easy to reference quickly during interview prep?
- If records of earlier rounds are provided, judge the sheet against what ACTUALLY happened: does it still prepare them for what comes next, or is it stale — covering ground already settled while missing concerns the interviewers raised?`;

export const ANSWER_LENGTH = `- Most application questions are short and factual (e.g. "rate expectations", "notice period", "preferred location", "years of experience"). Answer those DIRECTLY in 1-2 sentences, just what's asked. Do NOT add a pitch, do NOT recite the applicant's background, do NOT turn a simple field into a cover letter.
- Write more (a paragraph or two) ONLY when the question clearly invites depth, e.g. "describe a time when…", "why do you want to work here?", "tell us about a challenge".
- Never pad: no greetings, thanks, or sign-offs unless the question itself asks for a message/letter. Recruiters skim many of these, so be direct and tight.`;

export const ANSWER_REVIEW = `- Review their OWN answer — respect their voice and suggest improvements; don't rewrite from scratch or invent a different persona.
- Ground your points in their actual experience from the profile data; flag any claim the profile doesn't support.
- If the answer is strong and ready to submit, say so! Don't force improvements where none are needed (and set revisedText to null).
- Consider relevance to the question and this job, specificity, and persuasiveness.`;

export const STORY_FORMAT = `using EXACTLY these section headings, each on its own line: "## Situation", "## Task", "## Action", "## Result", and optionally "## Reflection". Under each heading, write the applicant's answer in the first person. No preamble, no other headings, no bullet-point-only sections. Write it as they would actually say it out loud.`;

export const STORY_GUIDELINES = `- Ground EVERY detail in the applicant's actual profile data: real projects, real technologies, real outcomes. Never invent a situation, a metric, or a result the profile doesn't support. If you don't have a number, describe the outcome qualitatively rather than fabricating one.
- Situation & Task: set the scene concisely. Action: the heart of it, what THE APPLICANT specifically did (not the team in general). Result: the concrete outcome. Reflection (optional): what they learned.
- Sound like a real person telling a story, not an LLM reciting a résumé. Warm, specific, confident but not boastful.
- Keep it tight: a strong spoken answer is ~200-350 words, not an essay.`;

export const STORY_REVIEW_POINTS = `Cover the STAR structure (is the Situation clear? is the Action really about THEM? is the Result concrete?), specificity, and how convincing it is.`;

export const STORY_REVIEW = `- Review THEIR story in THEIR voice — sharpen it, don't rewrite it into a different persona or a different anecdote.
- Ground every point in their actual profile; flag any claim the profile doesn't support rather than polishing it.`;

export const PREP_SHEET_GUIDELINES = `- Make it practical and scannable: short bullets and key phrases, not paragraphs or an essay. It's a reference, not prose.
- Fit the content to the topic: talking points, key facts/numbers to mention, concise answers to likely questions, technical refreshers, things to remember.
- Ground concrete claims (numbers, projects, outcomes) in the applicant's actual profile, and never invent experience or metrics. General technical facts for a topic are fine.
- Sound like the applicant's own notes to themselves.`;

export const PREP_SHEET_REVIEW_POINTS = `what's useful, what's missing, what's too vague to be a quick reference. Is it scannable? Are the concrete claims grounded in their profile?`;

export const PREP_SHEET_REVIEW = `- Keep it THEIR sheet in THEIR voice — sharpen and fill gaps, don't replace it with a generic template.
- Flag any claim the profile doesn't support rather than polishing it.`;

export const POST_RULE = `a post is the applicant's own writing. You may write a post only FROM MATERIAL THE APPLICANT GAVE YOU: their draft, their notes, the linked story, or what they wrote in their message below. You shape it, order it, cut it and tighten it. You do not supply the substance: no events, decisions, numbers, outcomes or opinions that are not in that material. Their profile (below) is for checking facts and naming things correctly, not a source of things to write about.`;

export const POST_QUESTIONS = `ask for the material: the three or four specific questions whose answers would let them write it in their own words (what happened, what they decided and why, what came of it, what they would tell someone else). Do not draft a sample "to get them started".`;

export const POST_GUIDELINES = `- Keep the applicant's voice and their own phrases where they work. Plain, specific, first person. No hype, no "In today's fast-paced world", no closing call to action.
- Use only what the material says. Leave out names of clients, employers' internal systems and confidential figures unless the material shows they are meant to be public.`;

export const POST_REVIEW_POINTS = `does the opening earn the read, is it specific, is it in their voice, is anything unclear, too long, or a claim their profile does not support? Flag anything that may not be theirs to publish: client names, an employer's internal systems, confidential numbers.`;

export const POST_REVIEW = `- Keep it THEIR post in THEIR voice. Tighten and clarify; never add events, results or opinions that are not already in it.`;
