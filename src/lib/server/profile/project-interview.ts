/**
 * Write a role project's CV entry by interviewing the applicant about it
 * (planning/STORY-INTERVIEW.md in the ops repo).
 *
 * The other ways a project gets written start from material: an uploaded
 * archive or a scanned repository (`propose_project_from_code`), or the
 * profile itself (the STAR builder). Both fall short on the projects people
 * most need help with, the old client work nobody kept the code of: the
 * material is a client's name in a bullet, so a model writes a thin story or
 * pads it. This asks instead. A few pointed questions, aimed at what the role
 * and the project do not say yet; then a draft written only from the answers.
 *
 * Two calls, both stateless. The questions and answers live in the browser
 * until the applicant applies a draft, and then they are kept as a note on the
 * project (`saveInterviewNote`): their own words are the best evidence the
 * profile can hold, and a note is where the rest of the app already reads that
 * from (retrieval, the code suggestions, the tailoring).
 */

import { and, asc, eq, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	profile_document_projects,
	work_experience_achievements,
	work_experience_project_technologies,
	work_experience_projects,
	work_experience_technologies
} from '#lib/server/db/schema.ts';
import { runProfileAiChat } from '#lib/server/ai-chat/job-utils.ts';
import { directivesText } from '#lib/server/ai-chat/directives.ts';
import { toFirstPerson } from '#lib/server/github/project-proposals.ts';
import { extractNote } from '#lib/server/documents/extract.ts';
import { saveExtractedProject, setProjectSummary } from '#lib/server/documents/store.ts';
import { summarizeProject } from '#lib/server/documents/summarize.ts';
import { normalizeSkill } from '#lib/skills.ts';

/** At most this many questions a round: an interview, not a form. */
export const MAX_QUESTIONS = 5;
/** At most this many follow-ups after a draft. */
export const MAX_FOLLOW_UPS = 2;
/** Every answer together, as the prompt and the note may hold them. */
export const MAX_ANSWERS_CHARS = 12_000;

export interface InterviewQuestion {
	question: string;
	/** What the answer would fill, in a few words, so the question can be judged. */
	why: string;
}

export interface InterviewAnswer {
	question: string;
	answer: string;
}

export interface InterviewDraft {
	name: string;
	project_role: string;
	description: string;
	outcome: string;
	technologies: string[];
	/** The applicant's own words the outcome rests on, verbatim; "" when none. */
	outcomeFrom: string;
	/** Questions whose answer would fill a hole the draft had to leave. */
	followUps: InterviewQuestion[];
}

export interface InterviewContext {
	profileId: number;
	projectId: number;
	workExperienceId: number;
	project: {
		name: string;
		project_role: string;
		start_date: string;
		end_date: string;
		description: string;
		outcome: string;
		technologies: string[];
	};
	role: {
		name: string;
		position: string;
		location: string;
		start_date: string;
		end_date: string;
		description: string;
		summary: string;
		achievements: string[];
		technologies: string[];
	};
	/** The role's other projects, so the questions skip what they already tell. */
	otherProjects: { name: string; description: string; outcome: string }[];
	/** Summaries of what is attached to this project (Files & code). */
	sources: string[];
}

function day(value: unknown): string {
	if (!value) return '';
	if (value instanceof Date) return value.toISOString().slice(0, 10);
	return String(value).slice(0, 10);
}

/** The project, its role and what is attached to it, or null when it is gone. */
export async function loadInterviewContext(projectId: number): Promise<InterviewContext | null> {
	const project = await db.query.work_experience_projects.findFirst({
		where: eq(work_experience_projects.id, projectId),
		with: {
			work_experience_project_technologies: {
				orderBy: asc(work_experience_project_technologies.sort),
				columns: { name: true }
			},
			achievements: {
				columns: { description: true },
				orderBy: (t, { asc }) => asc(t.sort)
			},
			work_experience: {
				with: {
					work_experience_achievements: {
						orderBy: asc(work_experience_achievements.sort),
						columns: { description: true }
					},
					work_experience_technologies: {
						orderBy: asc(work_experience_technologies.sort),
						columns: { name: true }
					}
				}
			}
		}
	});
	const role = project?.work_experience;
	if (!project || !role) return null;

	const siblings = await db.query.work_experience_projects.findMany({
		where: and(
			eq(work_experience_projects.work_experience_id, role.id),
			ne(work_experience_projects.id, project.id)
		),
		orderBy: asc(work_experience_projects.sort),
		columns: { name: true, description: true },
		with: {
			achievements: {
				columns: { description: true },
				orderBy: (t, { asc }) => asc(t.sort)
			}
		}
	});

	const attached = await db.query.profile_document_projects.findMany({
		where: eq(profile_document_projects.work_experience_project_id, project.id),
		columns: { title: true, summary: true }
	});

	const names = (rows: { name: string | null }[]) =>
		rows.map((r) => r.name?.trim() ?? '').filter(Boolean);

	return {
		profileId: role.profile_id,
		projectId: project.id,
		workExperienceId: role.id,
		project: {
			name: project.name ?? '',
			project_role: project.project_role ?? '',
			start_date: day(project.start_date),
			end_date: day(project.end_date),
			description: project.description ?? '',
			outcome: outcomeOf(project.achievements),
			technologies: names(project.work_experience_project_technologies)
		},
		role: {
			name: role.name ?? '',
			position: role.position ?? '',
			location: role.location ?? '',
			start_date: day(role.start_date),
			end_date: day(role.end_date),
			description: role.description ?? '',
			summary: role.summary ?? '',
			achievements: role.work_experience_achievements
				.map((a) => a.description?.trim() ?? '')
				.filter(Boolean),
			technologies: names(role.work_experience_technologies)
		},
		otherProjects: siblings.map((s) => ({
			name: s.name ?? '',
			description: s.description ?? '',
			outcome: outcomeOf(s.achievements)
		})),
		sources: attached
			.map((a) => [a.title?.trim(), a.summary?.trim()].filter(Boolean).join(': '))
			.filter(Boolean)
	};
}

/**
 * A project's achievements as the one block of prose the prompts call its
 * outcome, one paragraph each: the shape it had before achievements replaced
 * the field (planning/ROLE-PROJECT-PARITY.md), so the prompts read the same.
 */
function outcomeOf(achievements: { description: string | null }[]): string {
	return achievements
		.map((a) => a.description?.trim() ?? '')
		.filter(Boolean)
		.join('\n\n');
}

const orNone = (text: string) => text.trim() || '(none yet)';
const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join('\n') : '(none)');

/** What the prompts are told about the project and its role. Pure. */
export function renderInterviewContext(ctx: InterviewContext): string {
	const { project, role } = ctx;
	const dates = (start: string, end: string) => `${start || '?'} to ${end || 'present'}`;
	const others = ctx.otherProjects.length
		? ctx.otherProjects
				.map((p) =>
					[`### ${p.name || 'Untitled project'}`, p.description.trim(), p.outcome.trim()]
						.filter(Boolean)
						.join('\n')
				)
				.join('\n\n')
		: '(none)';

	return `## The role
${role.position || 'Unknown position'} at ${role.name || 'an unnamed employer'}${role.location ? `, ${role.location}` : ''}, ${dates(role.start_date, role.end_date)}
What the company is: ${orNone(role.description)}
Role summary: ${orNone(role.summary)}
Achievements on the role:
${list(role.achievements)}
Technologies on the role: ${role.technologies.join(', ') || '(none)'}

## The role's other projects
${others}

## This project as it stands
Name: ${orNone(project.name)}
Your role on it: ${orNone(project.project_role)}
Dates: ${project.start_date || project.end_date ? dates(project.start_date, project.end_date) : '(not set)'}
Description: ${orNone(project.description)}
Outcome: ${orNone(project.outcome)}
Technologies: ${project.technologies.join(', ') || '(none yet)'}

## Files and notes attached to this project
${list(ctx.sources)}`;
}

/** Answered questions as the prompt and the note show them. Skipped ones are left out. Pure. */
export function renderAnswers(answers: InterviewAnswer[]): string {
	const answered = cleanAnswers(answers);
	if (answered.length === 0) return '(none yet)';
	return answered.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n\n');
}

/**
 * The answers worth keeping: trimmed, the unanswered ones dropped, and the
 * whole capped so a pasted essay cannot run the prompt over. Pure.
 */
export function cleanAnswers(raw: unknown): InterviewAnswer[] {
	if (!Array.isArray(raw)) return [];
	const out: InterviewAnswer[] = [];
	let total = 0;
	for (const item of raw) {
		const question = typeof item?.question === 'string' ? item.question.trim() : '';
		const answer = typeof item?.answer === 'string' ? item.answer.trim() : '';
		if (!question || !answer) continue;
		total += question.length + answer.length;
		if (total > MAX_ANSWERS_CHARS) break;
		out.push({ question, answer });
	}
	return out;
}

/** The model's questions, trimmed, deduplicated and capped. Pure. */
export function cleanQuestions(
	raw: unknown,
	max: number,
	asked: string[] = []
): InterviewQuestion[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set(asked.map((q) => q.trim().toLowerCase()));
	const out: InterviewQuestion[] = [];
	for (const item of raw) {
		const question = String(typeof item === 'string' ? item : (item?.question ?? '')).trim();
		if (!question || seen.has(question.toLowerCase())) continue;
		seen.add(question.toLowerCase());
		out.push({ question, why: typeof item?.why === 'string' ? item.why.trim() : '' });
		if (out.length >= max) break;
	}
	return out;
}

/**
 * Directives on how anything written for them should read, as the
 * application answers get them: positioning, writing style, personal details.
 */
async function writingDirectives(profileId: number): Promise<string> {
	return (await directivesText(profileId, 'answers')) || '(none recorded)';
}

/** The first round of questions, or the next one when some are answered. Null on any failure. */
export async function askInterviewQuestions(
	ctx: InterviewContext,
	answers: InterviewAnswer[]
): Promise<InterviewQuestion[] | null> {
	const answered = cleanAnswers(answers);
	const result = await runProfileAiChat<{ questions?: unknown }>(
		ctx.profileId,
		'ask_project_interview_questions',
		{
			projectContext: renderInterviewContext(ctx),
			answers: renderAnswers(answered),
			maxQuestions: String(MAX_QUESTIONS)
		}
	);
	if (!result.success || !result.response) return null;
	const questions = cleanQuestions(
		result.response.questions,
		MAX_QUESTIONS,
		answered.map((a) => a.question)
	);
	return questions.length > 0 ? questions : null;
}

/** A model draft as the editor can apply it. Pure. */
export function cleanDraft(
	raw: Record<string, unknown>,
	ctx: Pick<InterviewContext, 'project'>,
	asked: string[]
): InterviewDraft | null {
	const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
	// varchar(255) columns: a longer name or role would fail the save.
	const short = (v: unknown) => text(v).slice(0, 255);

	const have = new Set(ctx.project.technologies.map(normalizeSkill).filter(Boolean));
	const technologies: string[] = [];
	for (const item of Array.isArray(raw.technologies) ? raw.technologies : []) {
		const name = String(item ?? '').trim();
		const key = normalizeSkill(name);
		if (!name || !key || have.has(key)) continue;
		have.add(key);
		technologies.push(name);
	}

	const draft: InterviewDraft = {
		name: short(raw.name),
		project_role: short(raw.project_role),
		description: toFirstPerson(text(raw.description)),
		outcome: toFirstPerson(text(raw.outcome)),
		technologies,
		outcomeFrom: text(raw.outcomeFrom),
		followUps: cleanQuestions(raw.followUps, MAX_FOLLOW_UPS, asked)
	};
	return draft.description || draft.outcome ? draft : null;
}

/** The entry, written from the answers. Null on any failure. */
export async function writeFromInterview(
	ctx: InterviewContext,
	answers: InterviewAnswer[]
): Promise<InterviewDraft | null> {
	const answered = cleanAnswers(answers);
	if (answered.length === 0) return null;
	const result = await runProfileAiChat<Record<string, unknown>>(
		ctx.profileId,
		'write_project_from_interview',
		{
			projectContext: renderInterviewContext(ctx),
			answers: renderAnswers(answered),
			standingDirectives: await writingDirectives(ctx.profileId)
		}
	);
	if (!result.success || !result.response) return null;
	return cleanDraft(
		result.response,
		ctx,
		answered.map((a) => a.question)
	);
}

/** The note an interview leaves on its project. Pure. */
export function interviewNote(
	projectName: string,
	answers: InterviewAnswer[],
	date: Date
): { title: string; text: string } {
	const title = `Interview: ${projectName.trim() || 'this project'}, ${date.toISOString().slice(0, 10)}`;
	const body = cleanAnswers(answers)
		.map((a) => `**${a.question}**\n\n${a.answer}`)
		.join('\n\n');
	return { title, text: `# ${title}\n\nMy answers to the project interview.\n\n${body}` };
}

/**
 * Keep the answers as a note on the project, where Files & code lists it.
 *
 * Summarized like a typed note, best-effort: the note is kept when the
 * summary fails, as it is on the upload path.
 */
export async function saveInterviewNote(
	ctx: InterviewContext,
	answers: InterviewAnswer[],
	now = new Date()
): Promise<{ id: number; title: string } | null> {
	if (cleanAnswers(answers).length === 0) return null;
	const note = interviewNote(ctx.project.name, answers, now);
	const extracted = extractNote(note);
	const saved = await saveExtractedProject(
		{
			profileId: ctx.profileId,
			filename: null,
			title: note.title,
			workExperienceId: ctx.workExperienceId,
			workExperienceProjectId: ctx.projectId,
			kind: 'note',
			source: { type: 'interview' }
		},
		extracted
	);
	const summary = await summarizeProject(ctx.profileId, extracted.files).catch(() => null);
	if (summary) await setProjectSummary(saved.id, summary.summary, summary.keywords);
	return { id: saved.id, title: note.title };
}
