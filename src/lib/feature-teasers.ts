/**
 * What a signed-out visitor sees about the page they were trying to open.
 *
 * Every page in the app sends a visitor without a session to
 * `/login?redirect=<path>` (`requireAuth`). The guide links to those pages
 * throughout, so a reader who clicked "Devices" in the middle of reading about
 * devices used to land on a bare sign-in form with no trace of why they came.
 * The login and signup pages look the path up here and, when a teaser covers
 * it, show what the page does beside the form.
 *
 * The copy is public, so the rules for the site's words apply
 * (sjs-ops `planning/PUBLIC-SITE.md`, decision 3): "import", never "scrape";
 * no job board named; AI suggests, the user writes. Each teaser says only what
 * its guide section says, and links to it for the rest.
 *
 * A page with no teaser (account deletion, profile settings, the dashboard)
 * gets the plain sign-in form: those are for people who already have an
 * account, and there is nothing to sell them.
 */

export interface FeatureTeaser {
	/** App path this covers, and every path below it. */
	path: string;
	title: string;
	/** One or two sentences: what the page is for. */
	pitch: string;
	/** Three short points, each something the guide also says. */
	points: string[];
	/** Guide section with the rest of the story. */
	guide: string;
	/**
	 * A picture of the page, where there is one: a file pair in
	 * `components/site/teaser-pictures/` (`<name>-light.webp`, `-dark.webp`)
	 * and what it shows, for someone who cannot see it. The pictures are of an
	 * invented account, and `npm run site:pictures -- --cards` in the cloud
	 * repo retakes them. A page that is empty for a new account has none.
	 */
	picture?: { name: string; alt: string };
}

export const featureTeasers: FeatureTeaser[] = [
	{
		path: '/jobs/import/devices',
		title: 'Devices',
		pitch:
			'Your saved searches run in a real browser on a device, signed in as you, opening the pages you would open yourself. It can be your own computer, a home server, or a device a friend shares with you.',
		points: [
			'Run it on your computer with the desktop app, or always on with Docker on a home server.',
			'Invited by a friend? Use their device, with nothing to install.',
			'Share your own device with people you trust, and revoke it any time.'
		],
		guide: 'devices',
		picture: {
			name: 'devices',
			alt: 'The setup steps for a device: the desktop app or Docker, with downloads for Windows, macOS and Linux.'
		}
	},
	{
		path: '/jobs/import/config',
		title: 'Job Preferences',
		pitch:
			'Say once what you are looking for, and every job that comes in is scored against it and your profile.',
		points: [
			'Job types, remote, hybrid or on-site, locations and experience levels.',
			'Have jobs from company career sites found for you each night.',
			'Hide jobs that pay below your ask, whatever currency they are quoted in.'
		],
		guide: 'matching',
		picture: {
			name: 'match-config',
			alt: 'The job preferences: job types and work locations, with full-time, remote, hybrid and on-site ticked.'
		}
	},
	{
		path: '/jobs/import/notifications',
		title: 'Top Matches by Email',
		pitch: 'Your top matches in your inbox, as often as you like.',
		points: [
			'Pick how often it comes and the lowest score worth sending.',
			'Only jobs that fit your profile and your preferences.',
			'Raise the bar any time it fills up with jobs you do not open.'
		],
		guide: 'matching'
	},
	{
		path: '/jobs/import',
		title: 'Job Import',
		pitch:
			'Save the searches you would run on job boards, and Smart Job Seeker runs them for you and adds what it finds to your job list, scored.',
		points: [
			'Put the searches you rely on on a schedule, and new jobs arrive by themselves.',
			'They run in your own browser, signed in as you.',
			'Your passwords for job boards are never held on our server.'
		],
		guide: 'getting-the-best-results'
	},
	{
		path: '/jobs',
		title: 'Job Matches',
		pitch:
			'Every job you import is scored against your profile, so the best fits rise to the top and you start with those instead of reading everything.',
		points: [
			'A match score on every job, best fit first.',
			'Spot a skill you have on a job? Add it to your profile in one click.',
			'Ask the assistant what a posting really asks for, and where you fit.'
		],
		guide: 'matching',
		picture: {
			name: 'job-matches',
			alt: 'A posting for a full-stack developer with an 87% match score, its company, location and salary.'
		}
	},
	{
		// Stories and cheat sheets are both profile tabs now; the teaser covers the
		// sheets, and Stories gets the profile's.
		path: '/profile/cheat-sheets',
		title: 'Interview Prep',
		pitch:
			'Most interview questions are not new. Write your answers once, and keep them for every interview after.',
		points: [
			'STAR stories on your profile, under the role or project they are about.',
			'Cheat sheets for topics, questions to ask and numbers to remember.',
			'AI suggests improvements, every version is kept, and you choose which one is yours.'
		],
		guide: 'interview-prep',
		picture: {
			name: 'interview-prep',
			alt: 'A STAR story opened in its editor, with its situation and task written out.'
		}
	},
	{
		path: '/applications/salary',
		title: 'Salary Prep',
		pitch:
			'Work out what you want before the call, in writing, and see every application measured against it.',
		points: [
			'A salary ask and a freelance rate, each with what it leaves you after tax.',
			'A different ask per region, in its own currency.',
			'Each application shows whether your ask sits within, above or below its range.'
		],
		guide: 'salary-prep',
		picture: {
			name: 'salary-prep',
			alt: 'A salary ask of 65,000 euros a year, and what it leaves a month after pension and tax.'
		}
	},
	{
		path: '/applications',
		title: 'Applications',
		pitch: 'Every application, interview and follow-up in one place.',
		points: [
			'AI suggests a starting point for a cover letter or an answer, and you make it your own.',
			'Notes, transcripts and recruiter emails on each application, in order.',
			'Record which CV you sent, so you know months later what the interviewer read.'
		],
		guide: 'how-it-works',
		picture: {
			name: 'applications',
			alt: 'Two applications in the list: one with an offer to reply to, one with a final interview on a date.'
		}
	},
	{
		path: '/profile/resume',
		title: 'Resumes & CVs',
		pitch:
			'One profile and a version for each kind of job. Fix a typo once, and every version that shows it is fixed.',
		points: [
			'Each version decides what to print, down to single achievements.',
			'Tailored to a posting: it picks what to show, and never rewrites your words.',
			'Switch templates and languages, and download any version as a PDF.'
		],
		guide: 'resumes-and-cvs',
		picture: {
			name: 'resumes',
			alt: 'Two versions, Full-stack developer and Frontend developer, each with a resume and a CV as HTML and PDF.'
		}
	},
	{
		path: '/profile/share',
		title: 'Share Links',
		pitch: 'A private link to your CV for each person you send it to, and you see who looked.',
		points: [
			'Pick the version and the format for each link.',
			'Add a visit limit or an expiry date if you like.',
			'Delete a link and it stops working at once.'
		],
		guide: 'sharing-your-cv',
		picture: {
			name: 'share-links',
			alt: 'Two share links, each to one version of a resume, with their view counts.'
		}
	},
	{
		path: '/profile',
		title: 'Your profile',
		pitch:
			'Your experience, skills and preferences, written once. Matching, your CVs and your letters all start from it.',
		points: [
			'Start from the CV you already have.',
			'Work experience, projects, skills and education, in real detail.',
			'Decide for each item which of your CVs it appears on.'
		],
		guide: 'getting-the-best-results',
		picture: {
			name: 'profile',
			alt: 'Three roles in the work experience of a profile, newest first.'
		}
	},
	{
		path: '/data/connected-apps',
		title: 'Connected Apps',
		pitch:
			'Already use an AI assistant elsewhere, such as Claude? Connect it to your profile over the Model Context Protocol (MCP).',
		points: [
			'Sign in from the app, and choose what it may see and do.',
			'It can suggest changes, but rewriting what you wrote always waits for your approval.',
			'Revoke an app any time, and it stops working at once.'
		],
		guide: 'connected-apps',
		picture: {
			name: 'connected-apps',
			alt: 'The form that connects an app: its name, the profile, and what it may do.'
		}
	},
	{
		path: '/billing',
		title: 'Plan & Usage',
		pitch:
			'Your plan comes with a monthly allowance for what costs money to run: a browser on a job board, and a language model reading or writing. Everything else is free.',
		points: [
			'See how much of this month you have used.',
			'Run out? Add extra usage from €5, and it does not expire.',
			'Browsing jobs, editing your profile and tracking applications cost nothing.'
		],
		guide: 'usage'
	}
];

/**
 * The teaser for a path, or null. The most specific one wins, so
 * `/jobs/import/devices` is Devices rather than Job Import. A query string
 * or fragment is ignored: `/jobs?minScore=50` is Job Matches.
 */
export function featureTeaserFor(target: string | null | undefined): FeatureTeaser | null {
	if (!target) return null;
	const path = target.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
	let best: FeatureTeaser | null = null;
	for (const teaser of featureTeasers) {
		const covers = path === teaser.path || path.startsWith(`${teaser.path}/`);
		if (covers && (!best || teaser.path.length > best.path.length)) best = teaser;
	}
	return best;
}

/**
 * A `?redirect=` value that is safe to send someone to after signing in: a
 * path on this site. Anything else, including a protocol-relative `//host`
 * or a backslash some browsers read as one, comes back null.
 */
export function safeRedirectPath(raw: string | null | undefined): string | null {
	if (!raw || !raw.startsWith('/')) return null;
	if (raw.startsWith('//') || raw.startsWith('/\\')) return null;
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\\]/.test(raw)) return null;
	return raw;
}
