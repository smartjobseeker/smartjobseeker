/**
 * What `read_guide` holds for an outside agent beside the user guide: how to do
 * a job that takes several of its tools, in which order, and what to ask.
 *
 * Here and not in the server's instructions, of which a client shows only the
 * first 4,096 characters. Not in the user guide either: that is written for the
 * person, and its pages are public. The chat is offered none of these, since it
 * has none of the tools they name, and neither is a read key.
 */
import { IMPORT_TASKS_PAGE } from '#lib/server/ai-chat/import-task-fields.ts';

export const JOB_SEARCH_SETUP = 'set-up-job-search';

export interface AgentGuide {
	title: string;
	/** Links are app paths, made absolute where they are read. */
	markdown: string;
}

export const AGENT_GUIDES: Readonly<Record<string, AgentGuide>> = {
	[JOB_SEARCH_SETUP]: {
		title: 'Set up their job search: what to look up, what to ask, and in which order',
		markdown: `# Setting up their job search

An import task is one search on one job site. You make the tasks, and the
applicant approves the start. Aim for a few good ones: every job a run brings in
takes from their plan.

## 1. Look before you ask

- list_profile_sections and read_profile_section: the work they do and want, and
  where they live.
- list_import_tasks: what they already search. Don't make a second task for it.
- list_job_platforms: the sites, and how each has worked lately.
- list_devices: whether a browser of theirs is connected.

## 2. Ask what that leaves open

In one message, with your own suggestion for each, so that "yes" is an answer:

- which job titles, when the profile points in more than one direction;
- where, and whether remote, hybrid or on-site;
- which sites. Suggest two or three that work lately and suit their field and
  country. Say so when one they name is not working;
- how often. Weekly or every few days is enough for most searches.

<!-- job-picks -->

Tell them that jobs from many companies' own career sites and from remote job
boards already reach them without a task, unless they turned that off, so these
are for the big job boards.

<!-- /job-picks -->

What holds for every job, such as only contract work, goes in their job
preferences (edit_match_config).

## 3. Connect a browser

A "browser" site is searched in a browser on their own device, and a "feed" site
needs none. When no device is connected, set one up first: set_up_browser if you
have a shell on a machine with Docker that stays on, otherwise they install the
desktop app from [Devices](/jobs/import/devices). A device you set up waits there
until they confirm it, so send them that link. A friend's shared device works
too, but only for the tasks they choose it for themselves, on each task's page. If they want to do that later, make the tasks anyway: a task made without a
device runs on the one of their own they connect, with nothing to pick.

## 4. Make the tasks

One add_import_task per search. Use a job title or one skill as the keywords,
and put places, work location and level in their own fields. Leave out a filter
the site lacks. Tasks are made paused, so tell them nothing is running yet. If
your key asks before every change, they approve each task first, and it has an id
only after that.

## 5. Start them, once

For a site that needs a sign-in, they sign in themselves before the first run:
the task's page has a button that opens the sign-in page in that browser. Never
ask for a password.

One start_import_tasks call for all of them, with run_now true and no schedule.
Give them the link and what the answer says about their usage. They approve it
there. On one device the tasks run one after another.

## 6. Look at what came in

When they say they approved it, call list_import_tasks with each task_id. A run
takes a few minutes, so don't keep asking.

- Compare the titles and places it found with the search. A site can ignore the
  keywords, and the run still counts as a success.
- If the jobs are off, suggest other keywords with edit_import_task. That waits
  for their approval now that the task has run.
- If a run failed, say why in plain words, and what they can do about it.

## 7. Then a schedule

For the tasks that brought in good jobs, one more start_import_tasks with
every_days, an hour that suits them, and run_now false. Leave the others paused.
The matches are on [Jobs](/jobs), and [Matches by Email](/jobs/import/notifications)
mails them the best ones.

## Theirs to do

Adding a site that is not listed, changing the address a task opens, signing in,
stopping a run and deleting a task: all on
[${IMPORT_TASKS_PAGE.name}](${IMPORT_TASKS_PAGE.path}).
`
	}
};

export const AGENT_GUIDE_SLUGS: readonly string[] = Object.keys(AGENT_GUIDES);

export function agentGuide(slug: string): AgentGuide | undefined {
	return Object.hasOwn(AGENT_GUIDES, slug) ? AGENT_GUIDES[slug] : undefined;
}
