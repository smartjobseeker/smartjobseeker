/**
 * How the assistant opens an empty chat: what it can do on the page behind it,
 * and questions to start with. Written here rather than by the model, so that
 * opening the chat stays free and instant.
 *
 * Only ask what the page's scope can answer (chat-context/scopes.ts): the jobs
 * list, for one, does not show the assistant its jobs.
 */
export type ChatGreeting = { text: string; questions: string[] };

const WRITING: ChatGreeting = {
	text: 'I can write this text with you: a first draft, or changes to what you have. Each version I write appears on the page, and you choose which one to use.',
	questions: ['What should this text cover?', 'What would you improve here?']
};

const PROFILE_ENTRY: ChatGreeting = {
	text: 'I can help you describe this so that a recruiter sees what you did and why it mattered.',
	questions: ['What is missing here?', 'How can I describe this better?']
};

const DEFAULT: ChatGreeting = {
	text: 'I know your profile and your applications, and I can see which page you are on. Ask me about your job search, or about how Smart Job Seeker works.',
	questions: [
		'What should I work on next?',
		'What is missing from my profile?',
		'How do I set up a job search?'
	]
};

/** By route, without its `(group)` segments. The longest match wins. */
export const GREETINGS: Record<string, ChatGreeting> = {
	'/applications': {
		text: 'I can see all your applications here. I can compare them, or help you decide which one to work on.',
		questions: ['Which applications need a follow-up?', 'Compare my active applications']
	},
	'/applications/[id]': {
		text: 'I know this application: the job, what you sent and what has happened since. I can help you with the next step.',
		questions: [
			'What should I do next?',
			'Help me prepare for an interview',
			'What should I say in a follow-up?'
		]
	},
	'/applications/[id]/texts/[letterId]': WRITING,
	'/applications/[id]/texts/questions/[qid]': WRITING,
	'/jobs': {
		text: 'I can help you decide what to look for, and set the preferences your jobs are matched on. Open a job to ask me about that one.',
		questions: [
			'Which job titles should I search for?',
			'Help me set my job preferences',
			'How do I import jobs?'
		]
	},
	'/jobs/[id]': {
		text: 'I have read this job and I know your profile. I can tell you where you fit, where you don’t, and what to put forward.',
		questions: [
			'Is this job a good fit for me?',
			'What am I missing for this job?',
			'What should I emphasise if I apply?'
		]
	},
	'/profile': {
		text: 'I have read your profile. I can tell you what is thin or missing, and help you write it.',
		questions: ['What is missing from my profile?', 'How does my profile read to a recruiter?']
	},
	'/profile/work-experience/[id]': PROFILE_ENTRY,
	'/profile/side-projects/[id]': PROFILE_ENTRY,
	'/profile/stories/[id]': WRITING,
	'/profile/cheat-sheets/[id]': WRITING,
	'/profile/posts/[id]': WRITING
};

export function chatGreeting(routeId: string | null): ChatGreeting {
	const route = (routeId ?? '').replace(/\/\([^/]+\)/g, '');
	const match = Object.keys(GREETINGS)
		.filter((prefix) => route === prefix || route.startsWith(`${prefix}/`))
		.sort((a, b) => b.length - a.length)[0];
	return match ? GREETINGS[match] : DEFAULT;
}
