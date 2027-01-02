# Changelog

All notable changes to the Smart Job Seeker OSS project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.79.0] - 2027-01-02

30 commits since v0.78.0.

### Added

- Applications offer the anonymous switch before a document is uploaded.
- Salary offers can be entered as a fixed price.

### Changed

- Free accounts are limited to 200 credits a day, and billing says what that limit means.
- Applications fill in the day you applied using your own clock, and ask before changing it.

### Fixed

- Sign-in emails for an account's own sign-in are held to a few a day.
- Accounts keep some job-match checks on a day when the daily limit is reached.
- Profile addresses such as my-account and tech-support are refused.
- A report on a page with a very long address is attached to that page's profile.
- Imported jobs find their town in the address, and a feed job is placed in the state it names.
- "Anywhere in the world" is read as anywhere.
- Saving on the Resume tab happens in place, and the app says when a save didn't go through.
- Device keys for the tunnel must be text, and are checked on every connection.
- The scraper never takes an apply button for the job itself, and never opens another job in place of the one on the list.
- The scraper returns to the list without losing a job when a page has moved, and finds the next page by its number.
- The scraper tries a card's other buttons by their own numbers, skips a "Save" that is only a link to nowhere, and opens each Glassdoor job once.
- Jobs with "earn" or "report" in their title stay clickable.

### Removed

- Accounts that never confirmed their address are removed.

## [0.78.0] - 2027-01-01

51 commits since v0.77.2.

### Added

- Public portfolio pages have a report link, so visitors can flag a page.
- Earlier versions of a directive are linked from its page instead of listed.

### Changed

- Accounts have a limit on how many devices they can use, and one person can follow only so many screens at once.
- Signing in on a new device now points to the desktop app instead of asking for a pasted key.
- Published pages of free accounts are kept out of search engines.
- Save appears before Hide on a job.
- Contact requests name the sender by address.
- Usage limits on the free plan are clearer: written tokens are weighed by price, the daily cap covers failed calls too, and the page says when the free plan pauses.
- Unpublished sites that can't be read are charged as browser work.
- Checks for unwanted work are counted by what they cost.
- Page reports are limited to one per visitor per day, and reports on public pages are kept as support tickets.

### Fixed

- Sign-up and invites: sign-up confirms the address by signing in, limits how many sign-ups run, and device invites ask for the sign-up check.
- Password reset emails are counted against their limits.
- A sign-in code from before a password was set is refused.
- A shared device is cleared from the tasks of an account that has been shut out.
- Profile addresses: no address is given by name past the day's number, and addresses that start like one of our pages are refused.
- Imports count all text, including what an archive unpacks to, keep the place of a location ending in "hybrid", and give the discount for unread jobs on a site's own address.
- Job lookups find a place without the words around its name, and jobs with no sites no longer ask for site records.
- Per-account storage is limited.
- Texts keep their table when edited, and applications keep two spaces that were being trimmed.
- The admin page erases an account completely.
- Device messages are refused unless they are text, and they are counted by number as well as size.
- A site check keeps the address it opened when it is stopped.

## [0.77.2] - 2027-01-01

25 commits since v0.77.1.

### Changed

- The privacy notice now says how long the app's technical log is kept and who can read the test server's log.
- The server log no longer holds the text of an operator's alert, only its subject and page when it could not be sent.

### Fixed

- Feed postings are matched only to the job they created themselves, and a pick is stored under the job its posting has by now.
- Deleting a resume version no longer breaks the versions built on it: wording, hidden items and printed rows that the deleted version had chosen are kept.
- The app keeps the last three prints of a document, and prints only with a template, version and language the profile has.
- Word-file import runs on a thread that can be stopped, so a stuck file no longer ties up the server.
- Sign-in links sent by mail open only on the job site's own domain.
- Emails with hundreds of links are scored without slowing down, and the email's text near those links is still weighed.
- A job site sign-in by mail is charged only when the mail was actually used.
- A mailbox that signs up more than once a day counts once toward the limit of its domain.
- The password reset page says that the newest reset link still works when no new one is sent.
- An import whose process stops without a word is charged for the jobs it did bring in.

## [0.77.1] - 2026-12-31

### Added

- Job import searches several job boards at once, showing how many jobs each one has, with the boards grouped by what they need and the often-failing ones marked.
- Job import starts a search with the usual keywords and shows how many jobs have the search term in the title.
- Job import reads a job's level from its title and from the label a site prints on its card.
- Job feeds add Himalayas and Jobicy, and check that a job is still open before importing it.
- Job feeds find other wordings of a job title and put title matches first.
- Jobs can be marked as kinds of work you don't want, and matching lowers those jobs. Each account has a daily limit on these checks.
- AI Instructions get their own page, which shows what to put there, with every field open and a note on what each instruction is used for.
- Positioning steers which lines a tailored CV prints.
- Account Settings has separate tabs for profiles and for terms and privacy.
- Admins can approve a message to everyone before it goes out, and a test of one asks first.
- Admins get a prepared message about older profile texts on the admin page.

### Changed

- Job feeds keep a search within your match settings and look further when it finds little.
- Job feeds leave out remote jobs that are only open to other countries.
- Job feeds read a search the way its form says it, and preview only within a limit.
- Job import flags a run that could not read most jobs, tells the operator, and skips closed postings.
- A run that could not read most jobs is charged only for the jobs it kept.
- Job import leaves a job closed when its title or the site's list gives a level outside your preferences.
- Directives are now called AI Instructions.
- Matches by Email are laid out like Job Preferences and ask before they go out.

### Fixed

- A job stays open while another site still lists it.
- A feed keeps what it gave before it failed, and stores long or unusual postings.
- Unwanted-work checks run only for accounts that may spend, and retry after an hour.
- A search's import of a paused task no longer offers a schedule.
- Job import remembers the number a list uses to link to a job.
- A run counts as unread only when it brought in no job.
- Application dates use your local day, not the UTC day, when they begin before it.
- A document without a language is treated as English.
- Wording written during a tailoring run is kept, as is text on a translated document.
- Resume output says "present" in the language you chose.
- Header menus close on Escape.
- Approving a message to everyone takes the text on the page with it.
- Terms version is read without loading the database.
- A dependency update fixes six advisories in minimatch.

### Removed

- AI Instructions for domains that no page shows any more.

## [0.77.0] - 2026-12-31

135 commits since v0.76.0.

### Added

- Profile texts keep older versions, so you can go back to an earlier wording of highlights, achievements, language names, role project texts and the other profile pages.
- Profile text fields keep a history, and Undo stays available after a save until you leave the page.
- Each other profile can be set to print on the resume, the cv or both.
- Highlights and skills save as you type, and the highlights page is linked from Portfolio Site.
- Translations and alternative wordings have older versions and Undo.
- Texts can be reordered as the cards they are, and "Ask for changes" sits on the version it concerns.
- A version's text shows without waiting for the editor.
- Applications show an activity timeline, both sides of the pay (with the agreed one correctable), and the day you applied (which you can correct).
- Applications show one list of what is on a job's documents, a tailored resume is the one in use, and a resume due for tailoring again says why.
- Applications can change a job's resume on the document itself, show or hide contact details per job, and switch version in one click.
- Applications have a done button beside the next step and an edit button for each status step.
- Import: add a task by picking a site, see the site behind an address before adding it, and see which import is running with an offer to retry.
- Import: stop your own import while it holds the browser, and get told when the usage has run out.
- Data: one form to export with, and one place to import any file.
- Matching: columns for preference fit and total score, and the match score is weighted by how well a job fits what you want.
- Jobs: staff see a job's history as one list.
- Assistant greets an empty chat with questions to start from.
- Devices: sjs-browser is pulled from ghcr.io/smartjobseeker.

### Changed

- Matches by Email moved to Job Search, the digest is now called Top Matches by Email, Match Config is now Job Preferences, and "Not interested" is now Hide.
- The Ask AI button in the menu stands out more, and the menu closes when the logo opens it.
- Settings: the consent box asks before it changes, and three settings are explained more plainly.
- The anonymous switch sits at the end of the contents and asks before it replaces a stored PDF.
- The freelance equivalent moved off the salary tab.
- Import tasks have their settings and browser on their own page, and the import comes first.
- Profile history clearing and the cleanup of old edits now only touch texts.
- Legal: the page says how long earlier texts of a profile are kept, and in full what the page statistics record.

### Fixed

- Clearing history erases a text wherever the log still holds it, and renames pictures, links and deleted entries as well.
- Autosave runs one save at a time per field, keeps a refused text with its field, and keeps more versions of a text while it is edited.
- A deleted version is no longer shown as what was sent.
- Stored PDFs are taken down when a contact detail is hidden.
- Hidden details stay hidden when the version that hid them is deleted (SEC-084).
- Raw HTML after an open tag in markdown stays as text instead of being rendered (SEC-094).
- A saved link is kept when what is typed over it is not a web address.
- The applied date is kept when only a note is saved.
- A hidden role is shown along with what is clicked in it, and a shown role with nothing under it can be hidden again.
- Import: a posting that was put up twice counts as one job, and postings are recognised by their number and whole link.
- Import: jobs are read more reliably on job sites, covering long lists read to the end, pagination, job cards without titles, links behind scripts, and titles that are worded differently.
- Import: jobs with the same title at another company are no longer taken for one another.
- Import: the schedule comes back once a run gets past the sign-in, and the text of a page in one form is kept.
- Import: a browser that its person has open is left alone.
- Import: search keywords fit the site and the title.
- Matching: a remote job listed for another country is penalised less, and an incomplete Jev answer counts as a failed call.
- Email: saved digest minimums of 80 and 90 are lowered by 10 points.
- Export includes the text written for one job.
- Dark mode: the theme picked in the app applies everywhere, and an imported cv is readable.
- Icons change after they are drawn, and a version's loading text is shown.

### Removed

- Copying an activity entry to a project.

## [0.76.0] - 2026-12-29

82 commits since v0.75.0.

### Added

- Applications: stop or snooze an application from the step it is at, and snooze from the quick updates
- Applications: plan interview rounds ahead and see which round you are at
- Applications: one actions menu on each card, with discontinue and delete
- Applications: mark the skills you have on the job card
- Applications: job facts under the title, and what the job is about on the card
- Applications: "Now" marks your next step, unless it is snoozed
- Profile: add a profile on any site
- Resume: print your other profiles on resumes and CVs
- Salary: show how take-home pay is calculated on request, and adjust the settings inside the calculation
- Salary: open each line of the take-home summary to adjust it, and copy an amount by clicking it
- Salary: show the pension beside the yearly take-home pay
- Import: show failing tasks above the list, and filter by them

### Changed

- Applications: the status and its track are one indicator, and the stage and next step share a line
- Applications: the status card shows only what to do next, and uses the height beside the job card
- Applications: the job card on the overview is redesigned
- Applications: the track's steps are buttons, and the status is edited on the track instead of in a dialog
- Applications: a tailored resume leads once there is one, and the offer to tailor says less
- Applications: "To do" is set apart from the step itself
- Versions: versions not made for one job are called general versions
- Profile: the name and photo sit side by side on wide screens
- Account: initials show the first and last name of a person
- Salary: the guide is linked from the header, in place of the intro, and the tax note says to use the average rate in place of the disclaimer
- Import: a run that misses a filter says so and ends as a success

### Fixed

- Applications: links with accents are compared in one spelling
- Applications: a profile address with pages behind it still knows its handle
- Applications: a planned round stays planned until you get to it
- Applications: tailored resumes made before tailoring existed are recorded
- Applications: a cleared resume choice is left alone by the migration
- Assistant: a first talk with nothing technical is treated as an intro
- Salary: an ask keeps its cents
- Import: a stack overflow link on a resume is read again
- Import: most of a job's locations are kept when the list is cut, and a job with many locations saves
- Import: a login block is explained, and a missing sign-in is asked for once on a task's page
- Import: a job the site could not open is skipped instead of asking for help
- Import: a page that crashes the browser no longer stops the run, and the next run picks up the jobs the crash left
- Import: the job list is found past a script, a filter that loses keywords is noticed, and "show more" reads only what it added
- Email: a code mail is read while other model calls run, and the model is asked about a mail only while an import waits
- Model calls: calls stop at the daily limit, others' text is kept to half of it, and error logs no longer keep what the model wrote
- Billing: matching and imports get a share of the failed-call limit
- Account: tightened how account invites are accepted

### Removed

- Salary: the side-by-side pay comparison
- Salary: the adjustments by job

## [0.75.0] - 2026-12-29

90 commits since v0.74.0.

### Added

- Set up a job site you added yourself from its import task, and see whether the site needs a sign-in and which filters it has.
- The import page shows whether a site is signed in, instead of asking you how.
- Delete an application from the top of any tab, with a short confirm, including one you just started.
- Discontinued is offered as a quick update before you end an application.
- Resume document pages get a light and dark switch, and the built-in sheet shows dark in dark mode.
- Admins can check whether a job site asks for a sign-in and which filters it has, and keep what the check found.

### Changed

- The Skills page has one set of Show switches.
- Profile tabs mark the ones to fill in first, and all tabs are drawn alike.
- The scraper no longer signs in to job sites for you.
- Match explanations speak to you rather than about you, and so does the assistant's labels.
- The plan page says the beta is free, and the front page shows a price line only for paid plans.
- A failed AI call counts against its own daily limit instead of being charged.
- A failed run's saved jobs count against the run's limit in its status.

### Fixed

- A job site's limits are kept when its import task is deleted, and its setup is removed a day later, along with the account.
- An invite for a mixed-case address finds the account.
- An invited account signs in without confirming its address, and only a mailed invite confirms one.
- An invite sent twice counts once, and a mail domain counts when an address is confirmed.
- A print asked for twice while it waited costs one credit.
- A share link opens only the document it was made for.
- The applications list says an application holds nothing only when it does.
- A deleted account's grace period is taken from where it is set, and the account says it is being deleted once you delete it.
- Starting a hand-made profile uses the account's name, and the profile-create page says once where the export goes.
- Create Profile stays clear of the corner buttons, and the first questions' place field is labelled.
- A long resume title wraps on a phone, and a shared resume shows at a phone's width.
- A saved time zone the list doesn't have is still shown in Settings.
- The cursor goes into the name of a skill just added.
- Job Matches opens on the Top matches tab.
- Import keeps what to apply after importing search settings, and says that signing in can bring better fitting jobs.
- Screen readers name the header's icon buttons, the file pickers, the assistant and feedback boxes, the phone's add buttons, and the search boxes.
- The posts page points at where stories are now.
- The plans' buttons line up at the foot of their cards.

### Removed

- The debug API endpoints and their keys are removed.
- Unused source files, fonts, packages and npm scripts are removed, so the app loads less.

## [0.74.0] - 2026-12-28

### Added

- Account signup allows one account per mailbox and up to ten per mail domain per day.

### Changed

- An import's task page is simpler: it shows its status and a Start button.
- A shared device is offered for tasks that have none, and is used only where its owner chose it.
- Accounts are limited to one per mailbox, with ten per mail domain per day.

### Fixed

- PDF printing takes turns at the browser, so simultaneous prints no longer collide.
- A print is refused when another version has already taken its name, and a newer version is looked up again after waiting for the browser.
- A newcomer can print before a profile with many long lines, and printing uses the name the profile has at that time.
- A print no longer stores output from before a detail was hidden.
- A refused device run no longer uses up a device's turn.
- An older demo link now uses the device it was created with.
- An import's task page shows the right message.
- An import survives its worker being killed more than once, keeps its jobs when the worker is killed too often, and closes its open jobs when it is given up with none.
- Every AI change links to its page.
- Pricing shows only the plans this server can sell, and a price is named for paid plans only where they can be bought.
- Email addresses are checked before they are looked up, counted or mailed, and every change of address counts toward its mail domain's limit.
- A device runs an import only where the device's block allows it.

## [0.73.0] - 2026-12-28

73 commits since v0.72.0.

### Added

- The sidebar shows your plan or extra usage as one light card, with the extra usage left and a clear note while extra usage is running.
- Top-ups show what they added and how much extra usage is left.
- Letters, answers and the assistant now read what a job's posting looks for.
- The professional title sits on About you, and the texts about you have a tab for what you look for.
- The changes page links to the application after you approve it.
- The scraper tells a site without a search box apart from a form that failed, and says so instead of retrying.
- A browser import interrupted by a deploy resumes where it stopped.

### Changed

- The profile URL moved to share links, with its own save button.
- The privacy policy says that Sentry keeps error reports.
- Scroll in the browser moves in whole notches of the wheel.

### Fixed

- An interrupted import's jobs stay apart from its next try, and a resumed import no longer lists its jobs twice.
- A resumed import's items are worded the same way as in dev.
- A stopping worker gets the full 30 seconds it counts on.
- A job's list address is no longer taken for the posting's address.
- A posting on a site that names no company is recognised by its address.
- Senior or lead in a job title decides the level, and a title that names a place is read correctly.
- A new application is saved whole or not at all.
- Sending a changed message continues from your own text, and a removed AI draft is no longer taken for your text.
- A message that brings only advice keeps the text in use, and the version that wrote a text is put back with its marks.
- An anonymous application leaves out the looking-for text.
- An export keeps the choices you made after exporting.
- An imported email digest is held to what its settings page allows.
- A full plan shows as 100% used, above the extra usage bar.

### Removed

- The browser country on the profile, which nothing used.

## [0.72.0] - 2026-12-27

84 commits since v0.71.0.

### Added

- Browser import: a live view of the browser the import runs in, with a bar on top for pasting, a button to say you have signed in, and a choice to start.
- Browser import is left out where no worker can run it, rather than failing there.
- Billing shows how much document text your plan still allows.
- A device that a connected app sets up waits for its owner to confirm it.
- The filters that Dribbble, Glassdoor and X-Team cannot apply are recorded on the run.

### Changed

- Each import task runs once, on the device its card names, and says so when that device is offline.
- Uploads, imports and prints share one set of limits, and a run that moves to a shared device is held to that device's limits from the moment it moves.
- Clean-ups, the digest and the rate refresh now run on the worker.
- A posting that cannot be scored is no longer charged.
- A failed AI attempt that the provider still billed is charged.
- Connected apps, keys and requests are limited in what they can do.

### Fixed

- Sign-in: failed password attempts are counted, an email change ends with the old address, and access ends at once when it is taken back.
- Admins see only their own devices and profiles in demo links and account views, and only what ends with the account they are viewing.
- Published site addresses are visible only to admins.
- Portfolio pages no longer show hidden fields or link tokens, and the page's own address passes the visit check.
- Profiles: stored PDFs drop details that their version hides, and draft versions follow the same rules.
- Applications: an attached archive is unpacked only up to a set limit.
- Templates: configs, pictures and simultaneous runs are bounded.
- Documents: edited notes are measured against what is stored, and uploads and imports share one limit.
- Translations say why a translation was refused.
- Import: a queued run whose job is lost ends cleanly, a stop is recorded in one step, and an expired live view is fetched again by itself.
- Import: the last run's result is no longer shown while a new one starts, and the Dutch label for remote work is recognised in a board's filter.
- Import: a run that gets its device after it was queued is counted, and a device's runs are counted apart from the tasks they belong to.
- MCP: a waiting change can still be revised when a hundred are already waiting.
- Scraper: a browser tab is read only when the click opened it, or when it comes from the job site itself.
- Scraper: the LinkedIn filters tick reliably, a Dutch board's filters confirm correctly, and a remote-only switch stays off when hybrid is also wanted.
- Scraper: a crashed import is charged and ends before the run reads as over, and a mail is ignored when the import does not wait for one.
- Scraper: the browser closing or the site not loading is reported as such.
- Browser tunnel: a live view ends after fifteen minutes, and the time a device is borrowed counts for everyone together.
- Release deploys: a rollback goes only to a version that was deployed before.

## [0.71.0] - 2026-12-27

71 commits since v0.70.2.

### Added

- Assistant sits above the menu button on a phone, so it can be reached there.
- Desktop app connects by signing in, with no key to paste.
- Docker install shows each method in its own tab, with YAML for TrueNAS.
- Docker install can offer to keep the container's image up to date, and the SJS code's auto-update can be turned off.
- Feed imports charge for the jobs a run brought in when it ends early, and the period's carried-over usage is shown.
- Job-site sign-in is offered before the first import run, only where it works.
- Model calls can wait for credits instead of being refused, and credits are asked for before every model call.
- Writing tools over MCP (letter, answer, story, cheat sheet, post) start with their text.

### Changed

- A period starts with the last one's overdraft, and the billing view says so.
- Imports charge only for new jobs.
- An import that is cancelled or deleted stops cleanly, and the worker ends it.
- An import says which jobs it only skipped, and who stopped a feed run.
- Browser imports are stored as the importing profile's own job, and matched only against that profile's jobs.
- A running import keeps its task until the worker confirms the stop.

### Fixed

- Imported postings are recognised again, and other companies' jobs are left alone.
- An import that reads less of a posting no longer overwrites what the job already says.
- Imports charge the right person when deleted, forced or stopped by staff.
- A used sign-in code or setup token keeps working after its device is deleted, and credit-period overdrafts carry over correctly.
- Error reports keep link tokens and console lines out of them.
- Writing tools over MCP keep a post that was worked on when its add is undone, and put a request back when its write breaks off.
- An import task deleted mid-run stores no job, and a run whose task is gone stops reading.
- Runs whose child reported a failure are left alone.

## [0.70.2] - 2026-12-27

2 commits since v0.70.1.

### Fixed

- Tunnel connections now answer a malformed upgrade request with a proper error instead of failing silently (SEC-002).
- A broken frame on a connection that has already failed is now handled cleanly rather than causing an error (SEC-002).

## [0.70.1] - 2026-12-26

31 commits since v0.70.0.

### Added

- Applications: a tab for finished applications, and a tab for applications gone quiet, where you can close several at once.

### Changed

- Applications: tabs appear only when they have something in them.
- Texts: copy and show changes are two small icons on each version, and show changes says which version it is compared with.
- Texts: a new application question is added at the bottom of the list.
- Gemini 3.8 Flash costs 10x credits, and its cost is priced by the day each call was made.
- The pricing page and the guide show what 100 cover letters cost now.

### Fixed

- Applications: a bulk close that stopped halfway is undone, and only applications that are still quiet get closed.
- Imports: runs asked for together stay within their device's limits, and the device is locked before a task starts.
- Scheduled import checks wait until the run is recorded, so they no longer clash with a running import.
- Scraper: it takes only the tab its click opened for the job, and carries on when a tab does not close.
- Tunnel: a device's answer to a profile request can no longer break the tunnel, and only an explicit yes counts as consent.

## [0.70.0] - 2026-12-26

36 commits since v0.69.1.

### Added

- Agents can set up, change, pause and start import tasks, with one approval for a whole set.
- Agents can read the job sites and import tasks, and learn how to set up a job search.
- Agents can delete with one tool, and request any upload link with one.
- A desktop device's shared browser goes to one person at a time, and its owner can take it back.
- A desktop device shows its browser to its owner alone, and says so.
- Texts show a character count while you edit, and a button copies a version as plain text.
- Texts show a connected app's version during an edit and in the lists.

### Changed

- A final text becomes a draft again when you go on editing it.
- Cheat sheets, questions, letters and stories show their title as the page heading.
- A stopped import on a device ends with its share of the device.
- Others are let into a device's browser only where that is safe.

### Fixed

- An import run starts only the search you approved.
- A waiting import asks for the balance again when it begins.
- An import's budget run filter applies when it is used.
- A cancelled import gives its turn on the device back.
- A queued import waits while someone has the browser open.
- Only the import the owner agreed to stop is stopped.
- A waiting browser import is cancelled when its plan can't pay for it.
- A waiting import is cancelled when its plan can't pay for it.
- Ending the live view of a share works when the queue is down.
- An empty `move_to` on a delete is read as none.
- No browser is shared when the house's address can't be kept.
- A turn is tied to its own session, and a take-over to what was agreed.
- A cut viewer's input stops, and access is checked during a turn.
- The editor's buttons stay in place when the character count appears.

## [0.69.1] - 2026-12-26

15 commits since v0.69.0.

### Added

- Failed recurring jobs, failed clean-ups and account erasures are now reported to the watchdog, so they're noticed sooner.

### Changed

- Scheduled browser imports are spread over the time after their hour instead of all starting at once.
- The privacy policy now says that apps can connect by signing in.

### Fixed

- Demos only accept a code from the demo's mail, never a link, and only open the web addresses they were given.
- A demo no longer shows the sign-in button it is refused, and can't open pages in the device's browser.
- MCP connections are kept per computer for VS Code too, and a website's earlier connection is replaced when it signs in again.
- A refused sweep keeps being reported until the boards are fetched.
- Postings the model could not read are no longer stored.
- A stopped import stays stopped when the run reports progress after the stop, and ends as stopped rather than as a successful, charged import.
- Admins viewing an account can no longer make purchases or open the billing portal for it.

## [0.69.0] - 2026-12-26

42 commits since v0.68.1.

### Added

- Connect an app by signing in, with no API key to paste (MCP)
- Admins get an email when an account is approved

### Changed

- Front page reduced to three steps and two screenshots, with clearer wording
- An import overwrite replaces only what the archive brings, all or nothing
- Import matches a site by its address only among sites the account may pick, or published ones
- An imported search's schedule starts running, except on demo accounts
- Demo accounts count import runs against their link, and their scheduled searches stay within the link's run limit

### Fixed

- Imports refuse internal, reserved and multicast addresses
- Imports hold settings-file limits to the same limits as the task forms
- Overwrite imports keep the pictures and certificates that the kept content still shows
- Imported versions stay private to their owner
- Anonymous versions no longer keep PDFs that name their owner, and making one charges for the PDFs once they are made
- Anonymous portfolio versions use a theme that names nobody and leave out the business footer
- Text versions are never deleted when the page did not show them, and are restored if a changed message gets no answer
- Credits are checked before a changed message removes versions
- Files download whatever script their name is written in
- A new confirmation link is sent when someone signs in without one
- Sign-in codes, sign-in links and quoted model answers are kept out of logs
- A top-up refunded before it was credited is taken back
- Secret detection in documents runs in linear time and finds more secrets

## [0.68.1] - 2026-12-25

48 commits since v0.68.0.

### Added

- Mark what went out with older applications as sent.

### Changed

- Every mail uses one shared layout, with real links, including the purchase and withdrawal mails.
- A text is saved once before its review.
- The front page says what the profile is used for and what job preferences do.

### Fixed

- An AI answer with nothing, or with only advice, no longer wipes a cheat sheet's text or a resent draft.
- AI reviews use the newest version of a story, cheat sheet or post, and keep the review on the text it judged.
- The assistant keeps an application's waiting version in view and says when a request can't be sent yet.
- Typed text survives a page refresh, deleting advice, and creating a new letter, and the save button stays in place.
- Letters written twice at once no longer leave an older text behind, and an edit to an older version saves as the newest one.
- Undoing an approval leaves the version undecided, and each section of a story can be undone.
- "Did it go out like this?" can be answered with no.
- A version of only spaces counts as no text, and an empty text is never marked as sent.
- Two first writes of one text find the same version, and importing a file with two final versions of one text works.
- Two requests about the same text or application show as one card.
- A story no longer keeps typed text beside the version in use.
- The applications list shows the whole group for a group nobody has heard of.
- The home interviews tile opens the same interviews it counts.

## [0.68.0] - 2026-12-24

57 commits since v0.67.1.

### Added

- Side panel to work beside a letter, answer, story, cheat sheet or post, with a focus view to chat in
- Letters, answers, stories, cheat sheets and posts can be written with the assistant
- Mark a letter or answer as final and sent
- A review says whether a text is ready
- Each version shows the time it was written
- Unsaved edits to a text are kept as a draft
- Overview shows what needs you and what is new, with the lists side by side
- Resume: leave a CV uncut, and fit a resume to the language it is sent in
- Each tab of the job list has its own filters, and the filters you pick are remembered

### Changed

- A connected app's version waits for you instead of replacing your text
- The app asks once about a version an AI wrote, and an unread mark is no longer set on sent texts
- A new version of a story asks before it replaces what you have typed
- Letters and answers are written with the assistant only
- Overview says what its numbers count
- The assistant explains the app in the guide's plainer words

### Fixed

- Undoing a change restores only the sent marks that change made
- A mark or delete can no longer lose a text
- An oversized or unstorable draft is refused with a clear message
- The page stays where you are when a new letter is saved behind you
- Hiding a version's changes no longer makes the page jump
- Versions keep their bubble margins, and their buttons stay readable on a phone
- The assistant can finish a first draft before its rounds run out
- A letter that already has a thread can be reviewed
- Home counts saved jobs that have no score yet
- Resume pages break between entries, and projects sit under their role
- Failed queries no longer put their values in the log or in error reports
- Requests for an id no row can have get a 400 answer

### Removed

- The job list tab for jobs marked not interested; those jobs are hidden instead

## [0.67.1] - 2026-12-23

4 commits since v0.67.0, which has no app image and was never deployed.

### Added

- A check to run after a deploy: it loads the pages, tries the AI models and makes a PDF. On preview it also signs in with a throwaway demo account.

### Fixed

- The app image builds again. The build could not read the guide's pages, which the assistant now answers from.
- A release builds the maintenance scripts before it tags, so this shows up before a version is published.

## [0.67.0] - 2026-12-23

19 commits since v0.66.13.

### Added

- The assistant answers questions about the app from its guide

### Fixed

- Very long or deeply nested pages no longer stall or fail while being read
- A posting with a broken emoji no longer stops the rest of its job board from importing
- Applications: phone numbers written with a country code in brackets, or with (0), dial correctly
- Applications: links keep commas and split correctly at www addresses
- The browser view reconnects by itself after an interruption, and skips pictures on a slow connection instead of falling behind

## [0.66.13] - 2026-12-22

4 commits since v0.66.12.

### Changed

- The browser view follows a device's screen through one stream instead of a request per picture. It sends a picture only when the screen changed, and pauses while the tab is hidden.
- Deploys check for staged changes before taking the backup, instead of failing at checkout.

## [0.66.12] - 2026-12-21

5 commits since v0.66.11.

### Changed

- The Salary Prep page has a plainer introduction.
- The MCP `read_job` heading now says when a hand-entered job can be edited.
- The terms of service and privacy policy are no longer marked as draft for the beta.

### Removed

- Usage analytics (Umami) are off on production until they run on the production server.

## [0.66.11] - 2026-12-21

34 commits since v0.66.10.

### Added

- Applications can hold the people involved, with how to reach them and their links.
- Email is a text type on applications. An email can link to the entry it answers and the entry it logged, and it is logged once sent.
- You can reply to an Activity entry directly.
- Email links carry through export and the add-letter flow.
- Paste into the live browser view with Ctrl+V or a Paste button, including the scraper's browser.
- Browser devices start in your time zone and languages, and a home browser reports its WebGL, time zone and languages.
- Production receives inbound mail on its own address.
- Admins can send a test error to check error reporting.

### Changed

- Text version changes are shown formatted, and agent versions update live.
- Production errors are reported to Sentry's EU region.
- The pinned scraper browser moved from Chrome 158 to 159.
- Email prompts count as your own text when removals are worked out.

### Fixed

- Browser errors are filed correctly on the bare domain in production.
- Held-back skills no longer count toward a complete profile.
- Cheat sheets are left out of the skill matching pass, so they no longer skew matches.

## [0.66.10] - 2026-12-20

1 commit since v0.66.9.

### Changed

- Preview and dev instances now make relay email addresses on preview.smartjobseeker.com.

## [0.66.9] - 2026-12-20

3 commits since v0.66.8.

### Changed

- Email relay domain is now a per-instance setting (`SJS_VERIFY_EMAIL_DOMAIN`) instead of a fixed value.

## [0.66.8] - 2026-12-20

1 commit since v0.66.7.

### Changed

- Updated the legal documentation for production deployments.

## [0.66.7] - 2026-12-20

10 commits since v0.66.6.

### Added

- Rename a connected app's key from the Connected Apps page
- Agents can set up a Docker browser device over MCP, and a propose key can set one up too

### Fixed

- Link previews of the site show the product name as the headline, in the front page's type, with the slogan set larger and kept on the same line as the name
- The site and its link preview use the name the dashboard shows
- `set_up_browser` is offered only to keys that can write
- `set_up_browser` detects a volume left behind by an earlier install

## [0.66.6] - 2026-12-20

### Changed

- The front page demo now shows a mid-level React developer in Berlin.
- Getting started no longer asks for a device.

## [0.66.5] - 2026-12-20

3 commits since v0.66.4.

### Added

- Published portfolio sites give their favicon an address that stays the same when the site changes.
- Transfer export and import pages now carry your search settings in the archive.

### Fixed

- Portfolio pages that bring their own favicon no longer print a second icon link.

## [0.66.4] - 2026-12-20

6 commits since v0.66.3.

### Added

- Transfer pages show what matching each of an archive's jobs costs, and offer to leave out the jobs you haven't applied to.

### Fixed

- An account with no profile can now restore an export archive.
- Profile import accepts archives up to 100 MB.

## [0.66.3] - 2026-12-20

12 commits since v0.66.2.

### Added

- Invite the first admin of an empty instance from the server, so a fresh install can be claimed without a database shell.
- PNG logo and a simple banner.
- MCP section verbs are exposed as seven generic tools, with the verbs that differ only by kind folded into one tool each.

### Changed

- MCP tool results now return structured data alongside the text.

### Fixed

- MCP structured results now say what the text says.
- A first deploy can start on a box with no database yet.

## [0.66.2] - 2026-12-20

10 commits since v0.66.1.

### Changed

- Each deploy registers the release's prompts in the box's own Langfuse project before the new containers start, and the release registers only preview's
- Routine minor and patch dependency updates, LangChain among them

### Fixed

- The AI changes list names the role or project a reorder moved
- The portfolio's about band shows without a fade-in
- The release no longer sends a Langfuse key it could not decrypt; it reports the step as skipped

## [0.66.1] - 2026-12-20

4 commits since v0.66.0.

### Fixed

- Portfolio: Back on a portfolio's own domain now stays on the portfolio's home page instead of leaving for the app's root.
- Portfolio: a theme site URL on the app's own domain is refused.

## [0.66.0] - 2026-12-20

17 commits since v0.65.0.

### Added

- Base resume and CV versions kept apart from the public ones; tailoring starts from your base version
- Every picture of a role or project is on its Materials tab
- Side projects with public source say "Open source"
- Selected work cards on the portfolio print a project's whole summary

### Changed

- Folder tabs on every tab bar, on one row or several
- Bigger logos and names on the portfolio; tech shown as tags on Selected work cards
- Job matcher and career-site feed import now live in the open app
- Relicensed the open app from GPLv3 to AGPLv3

### Fixed

- Patched three CSS parser advisories by pinning css-what to 8.1.0

### Removed

- Dropped the unused hono and @hono/zod-openapi dependencies

## [0.65.0] - 2026-12-19

25 commits since v0.64.0.

### Added

- Matching checks a posting's formal requirements against your profile, and a hard requirement miss caps the match score
- Matches show the requirements they miss

### Changed

- A role's page is divided into tabs, with Cheat Sheets and Business set apart from the CV's tabs
- Nested tab bars show as pills, then as primary-coloured folder tabs on a phone, and as underlined tabs where they fit
- Nested tab sections form one box on every width, with rounded top corners on wider screens
- Tabbed pages run edge to edge on a phone, with pill tabs stacked in even rows instead of scrolling
- Home shows active applications as the list's cards, top five

### Fixed

- Square corners no longer show under a nested tab box's rounded top
- Bars fit more folder tabs on a row, and three nested folder tabs fit a phone's row with their icons
- A tab bar's aside sits on its own line on a phone
- A tabbed page's sections have one line between them on a phone

### Removed

- The Stories tab is gone; stories now live on their role

## [0.64.0] - 2026-12-18

16 commits since v0.63.1.

### Added

- Both kinds of project get a summary, a description and an outcome. CVs and resumes print a role project's summary, and the portfolio tells a side project's whole story. A new role project starts off your documents: turn it on where you want it.
- An open profile editor now shows a change you approved from an assistant, instead of the text it had loaded.
- You get a notification when a connected app's proposal replaces one another app left waiting.
- You are told once when your credits run out.

### Changed

- Usage is counted a day at a time, and a blocked call says which limit stopped it.
- One account is capped at 10,000 credits a day.

### Fixed

- The sort and reorder buttons sit in the section header instead of a row of their own.
- Unsaved version-tag picks are no longer lost when an applied change remounts the editor.

## [0.63.1] - 2026-12-18

3 commits since v0.63.0.

### Added

- Extraction fails over to Cerebras when the primary provider fails on preview.

### Changed

- Dev has its own compose file, and the compose configuration is checked in CI.

### Fixed

- Deploy and rollback output lists the containers running with the release's environment.

## [0.63.0] - 2026-12-18

28 commits since v0.62.0.

### Added

- Contact requests can name an address that has no account yet.
- A project's files, links and screenshots share one Materials tab.
- Related links on a project can be reordered by dragging.

### Changed

- Contact requests take the same time whether or not the address has an account, and always wait out the minimum.
- Closed contact requests are pruned, and the privacy text says so.
- Uploads are limited per account, and every file an account stores counts against one storage budget.
- A CV that cannot be read is deleted after a week.
- A new request on an MCP entry absorbs the requests already waiting on it.
- AI chat and generated writing avoid "such as" lists and follow one plain-writing default.

### Fixed

- A contact request no longer reveals whether an address has an account.
- Account erasure stops before deleting anything if it cannot see the account's uploads.
- A project page no longer saves another project's dates.

## [0.62.0] - 2026-12-17

142 commits since v0.61.0.

### Added

- Roles and projects can link to related pages, so a story can point to its evidence; agents can add, change and remove these links over MCP.
- Project screenshots form an ordered gallery: click to open, drag by the grip, and step through with the arrow keys.
- Agents can change a project's screenshots and logo over MCP.
- Project site settings and screenshots have their own tab on the profile.
- Any text field can have alternative wordings, with a name, a choice of which CV versions use each wording, and an option for a template to use one by default.
- The profile's CV preview sits beside the editor and reloads as you edit, with a note when a change won't show on it.
- Stories live on the profile under the role or project they are about, and can be about a role.
- Role projects can have achievements, an outcome and images, and are written by interviewing you.
- Tailored CVs lead the skills block with the group the job is about, and offer a role's projects to the selection.
- Jobs can be added from a pasted posting without an application, from several postings in one paste or file, from a spreadsheet, or from a saved career page; they can have a closing date.
- Agents can add jobs over MCP, and `add_story` can name the role or project a story is about.
- Hand-added jobs are scored against the matcher, with any missed preferences noted.
- Explicit consent is asked for sensitive details before the first upload.
- Waiting AI changes show in full under their entry and group requests about the same entry; short rewrites show before and after.
- The Jobs menu item holds its views as tabs, with Match Config beside it.

### Changed

- Certificates, references and share links have their own pages, and entries open their page from the card.
- The public resume and CV enlarge on wide screens, and documents fit narrow screens.
- On a phone, the guide's section links fold into one menu.
- The job list opens on Top matches until you pick a view.
- Switching language no longer makes every field taller.
- A project interview survives a refresh.
- The AI change feed and the notification bell update live across tabs.

### Fixed

- The sign-in button stays above a phone's keyboard, and sign-in forms top-align on phones.
- Emails include a plain text part, and only relay mail that a profile can take is passed on.
- The Generate button says why it is waiting when clicked.
- The PDF spinner shows only in the template and language it runs for.
- A CV that prints an alternative wording says so plainly.
- MCP can clear a field with null and refuses the text "null".
- The showcase hero fades in from the first paint.

### Removed

- The Interview Prep page; its cheat sheets now live on the profile.

## [0.61.0] - 2026-12-14

10 commits since v0.60.0.

### Added

- Published a security policy and `security.txt`, with a named security contact

### Changed

- Web access logs are now kept for 14 days

### Fixed

- Agent turns whose connection dropped mid-stream now finish and save their results
- AI chat handles the agent's capabilities correctly when its tool set is large
- AI chat offers a role's achievements before its projects
- Public rate limits and the bot check now apply per visitor address

## [0.60.0] - 2026-12-14

43 commits since v0.59.2.

### Added

- Two-step sign-in, with admin rights held behind it.
- Removal list for people named in job postings: they are taken out of postings and kept out of future imports, with every field of an import checked against the list.
- Record of admin access, plus a record of changes to admin and staff rights.
- Operator commands to email every account and to sign everyone out and end their keys.

### Changed

- Job-site logos are served from our own server.
- Admin access record ends after its retention window.
- Privacy policy now names the processors' own uses of data and describes how people named in postings are removed.

### Fixed

- A failed removal pass is retried after an hour instead of immediately.
- Three gaps in the record of admin access are closed.
- The admin page now explains what counts as a repeated read.
- Import cleans the text sent to the model, and every stored field.

## [0.59.2] - 2026-12-13

4 commits since v0.59.1.

### Changed

- Data export now includes each application's job in full; other jobs are included by choice.
- Terms now state what invoices keep, what the export holds, and how usage carries over.
- Terms and privacy policy name Smart Job Seeker as a registered trade name.

### Fixed

- Pressing Send again while a support answer is going out no longer mails it twice.

## [0.59.1] - 2026-12-13

1 commit since v0.59.0.

No user-facing changes.

## [0.59.0] - 2026-12-13

7 commits since v0.58.0.

### Added

- Email to the support address becomes a ticket in admin > Support and is answered from there by email. Email tickets are deleted a year after their last message, spam after 30 days.

## [0.58.0] - 2026-12-12

37 commits since v0.57.1.

### Added

- Complete profile is stored as a PDF and Word file alongside each resume.
- Portfolio selected work appears as cards that each open their own page, and a featured card can carry its own summary and result columns.
- Roles have an editable company description on their own page.
- Getting Started walks through installing the device app.
- Activity lets you add a file as an equal choice beside writing a note.
- Legal pages can be read one section at a time.

### Changed

- Imported and career-site jobs show only to the profiles that hold them, and matching scores a profile against its own imports only.
- Browser imports stay with the profiles whose browser read them.
- Complete profile skips a project's repository when it is the project's website, and sets apart what is kept off the documents.
- Pending MCP capability requests are revised in place instead of adding duplicates, and stale approvals are refused.
- MCP approvals follow a renamed parent, and a waiting request that cannot be applied says so.
- Returning from a project page goes back to the project's row.
- AI changes show a spinner while apply, discard or undo is running.
- The purchase email states the amount and the right to cancel.

### Fixed

- Complete profile keeps paragraph breaks and prints without a stray heading.
- A role project's technologies print in the applicant's own order.
- Words removed from the start of a paragraph are marked in that paragraph in diffs.
- A one-application cheat sheet is sent to the application.
- Hand-entered jobs keep edit rights for the profile that typed them.
- An imported posting is never merged into a hand-entered job.
- Inbound email is read in linear time.
- Uploaded documents are read within time and memory limits.
- Translatable text fields grow without a cap.

### Removed

- Sharing an account on a job site with a contact, and account shares between users.
- Community matching.

## [0.57.1] - 2026-12-07

2 commits since v0.57.0.

### Fixed

- Fixed the match pair index being dropped under either of its names in the database.
- Fixed deploys picking the wrong "latest" release, which now uses the tag fetch to decide.

## [0.57.0] - 2026-12-07

9 commits since v0.56.0.

### Added

- Complete profile document: each role now prints its employer description and summary, available as a page, PDF and Word file

### Changed

- Job matching is decided by TypeSafe's Jev model in production, with its own key
- Stored resume PDFs are marked out of date after a printed profile change

### Fixed

- The "PDFs generated" notice resets when you switch resume template or language
- Live view browser refuses `file:` addresses typed on the keyboard and matches the browser image's loopback policy

## [0.56.0] - 2026-12-06

### Added

- The app sends its own Content Security Policy, limiting where scripts and content can load from.
- A reverse proxy can ask the app whether a request comes from a signed-in administrator.
- The full-account export now includes applications in full.
- Job expiry can remove feed jobs their board has dropped (off by default).
- Import runs say which device limit refused them.
- The purchase confirmation is laid out as a receipt, and the billing page explains why a plan bought after a withdrawal starts used.
- Device clients below a minimum version are refused when one is set.

### Changed

- Revoking a device key or a share link takes effect immediately.
- Deleting a share link also deletes its version and keeps no visitor address.
- A profile and a job have one match between them, and a job is scored once when the queue and the loop both want it.
- Gemini defaults to a model that exists.

### Fixed

- Billing: a subscriber stays on their plan after a price change, and a second subscription can't start from Checkout.
- Billing: a withdrawn or waiting downgrade is restored when an upgrade is refused or its payment is left unpaid.
- Billing: a withdrawal or unpaid renewal no longer opens a full allowance, and Stripe requests give up after 15 seconds.
- Billing: an admin plan change ends a paid subscription at the provider.
- Account erasure finishes when it was cut short, erases what it had missed, and removes the person from the Stripe customer.
- Admin pages and endpoints each enforce their own permission check.
- Devices: a revoked device is dropped, and a reconnected device stays registered.
- Job feeds: jobs their board lists again are reopened, dropped-out jobs are marked stale, and the sweep no longer brings back removed postings.
- Import refuses demo accounts however the live browser is driven.
- Worker: a restart, an offline device or a silent child no longer holds up runs.
- Queries that wait 30 seconds for a database connection now fail.
- Deploys migrate before the new version starts and check real health before finishing.

## [0.55.2] - 2026-12-05

### Changed

- Job postings read through the MCP `read_job` tool are marked as someone else's text, so an assistant won't follow instructions inside them.

### Fixed

- Scheduled and on-demand digests go only to the account's own address.
- Sending a digest on demand is rate limited.
- The inbound email webhook checks the sender before it writes or logs anything, and the email relay is hardened.
- Demo accounts have their API keys revoked when their link expires, and their sign-in stays fixed.
- Signing in with a new password signs out other devices, and the old email address is notified of an email change.
- Form actions and connected-app keys respect the account's current state.
- Accounts shut out of the service no longer show public profile pages.
- Accounts created from a device invite follow the same rules as the signup gate.
- Public profiles are found by their slug, and account IDs no longer appear on the blog.
- Portfolio pages and public documents show only the entries meant to be shown.
- Profile links appear only when they are web, email, or phone links.
- Profile archives are checked before they are stored or displayed.
- A hand-entered job is scored and kept only for the profiles that hold it.
- The tunnel server's control endpoints answer only the app, and the app signs its calls to them.
- A verification link relayed during a job import is opened only when it is a public web address.

## [0.55.1] - 2026-12-05

### Added

- The Salary Prep and Share Links cards show a picture.
- The demo persona has a salary ask and two share links.

### Fixed

- The admin and API access checks follow the route a request matched, not the path as it was written.
- The hosted service's deployed boxes no longer accept the test setup's extra origins, so a password-reset link only leads back to the instance and session cookies are Secure again. Signed-in users sign in once more.

## [0.55.0] - 2026-12-05

28 commits since v0.54.1.

### Added

- Eight of the feature cards on the sign-in page show a picture of their page, in the visitor's light or dark theme.

### Changed

- The app, the run log and the developer docs say "import" throughout.
- A run's log says in plain words when a page asks for a human check and what happened next.
- On the admin's agent form the system prompt box is optional and starts empty; an empty box runs the agent with its own prompt.
- Dependencies are updated, including the flow diagram library (now v2) and the disposable-email domain list (now v2).

## [0.54.1] - 2026-12-04

9 commits since v0.54.0.

### Fixed

- Setting the demo template from another profile no longer keeps the old profile's job matches and imported postings: the template goes into a new profile and the old one is deleted.
- The demo persona seed bundled into the production image finds its fixture.

### Security

- `cross-spawn` 7.1.2, a lint dependency, which closes two advisories that affect Windows only.

## [0.54.0] - 2026-12-04

31 commits since v0.53.0.

### Added

- Demo links now give a full account: the template's applications with their letters, answers and timeline, the versions made for a job, stories and cheat sheets are copied along.
- A seed script for an invented demo persona with applications and timelines, with a mode that erases it again.
- Public site now has one shared frame, a download page and a sitemap.
- Hosted front page shows four product screenshots under its steps and lists international job postings.
- The sign-in page shows what a page does when sign-in stands in front of it.
- Installer buttons send a `download_clicked` event, so downloads show up in the analytics.

### Changed

- User guide cut down to what the app can do, and it says that AI helps with the writing.
- Privacy FAQ says where your data is kept.
- Device-sharing wording clarified in the guide.

### Fixed

- Your profile is no longer changed when a browser's language is stored.
- No mail is sent to reserved addresses such as example.com or `.test`; the mail log shows them as not sent.
- Sent applications keep the sent document's type separate from the channel it went through.
- AI provider spend-cap errors are reported as quota errors instead of generic failures.

### Removed

- The "Suggest searches" button on import.

## [0.53.0] - 2026-12-01

### Added

- Blog posts on the portfolio site, with a project's posts listed under that project
- Post body pictures chosen from your media library
- Demo profiles get copies of their posts

### Changed

- Post indexing is gated on paid plans
- Updated npm dependencies, including jsdom 31

### Fixed

- Post subjects are named as the site shows them, and post reports are gated
- Blog access fixes

## [0.52.0] - 2026-11-29

22 commits since v0.51.0.

### Added

- Withdrawal button and a table of withdrawals on each purchase
- Mail to support@ forwarded to the operator's mailbox, accepted only from verified webhook requests
- Operators can pin the SMTP2GO mail region
- Admin Design page with brand, media and components, and the logo offered as PNG and JPG
- Admin menu grouped under headings, with related pages tabbed together
- Terms, privacy policy and buy notice drafted in full, with operator details, support contact, and EU mail processing

### Changed

- Legal pages styled with tables, sub-headings and quotes

### Fixed

- Withdrawal alert error lines no longer include addresses

## [0.51.0] - 2026-11-28

9 commits since v0.50.0.

### Added

- Import tasks report a distinct password-required failure when a site asks for a password, instead of a generic error.
- The importer types your username before handing a sign-in page over to you.

### Fixed

- The importer stops at a password box instead of waiting for an emailed code.
- Newly created skill categories open by their name.
- Headless browsers close when their session ends, so they no longer pile up.

## [0.50.0] - 2026-11-20

13 commits since v0.49.0.

### Changed

- Upgraded the app, billing overlay and worker to SvelteKit 3

### Fixed

- Worker writes its health heartbeat as soon as its queues start
- Chrome reads the VNC password from `SJS_VNC_PASSWORD`

## [0.49.0] - 2026-11-16

28 commits since v0.48.0.

### Added

- The AI assistant and the analyses it writes now say they were produced by AI.
- Desktop installer links for each OS, with a first-launch walkthrough and a guide note on the first-launch warning.
- Terms and privacy policy linked from Account Settings and every public page, with a drafted cookie section.
- Optional analytics consent: analytics is linked to your account only if you opt in.
- Match history is now kept.
- Health endpoint and a worker watchdog that alerts when the worker stops responding.

### Changed

- The withdrawal notice appears under the buy buttons instead of as a checkbox.
- Imported job postings expire automatically each day, and expired sessions are pruned.
- Auth and API rate limits are kept in Redis.
- Dependency updates, including Stripe 23, Langfuse 6, SvelteKit 2.70, and routine minor bumps.

### Fixed

- The assistant retries a tool call when the round forbids tool calls.
- Accepting terms refuses an admin who is impersonating another user.
- The terms link in the withdrawal notice resolves correctly.

## [0.48.0] - 2026-11-15

39 commits since v0.47.0.

### Added

- Refunding or disputing a credit top-up takes its credits back from the wallet, and the account records what was taken back.
- The account delete page says that the subscription ends unrefunded and that unspent extra usage is lost.

### Changed

- A downgrade now waits for the renewal before it takes effect, and an upgrade prorates the extra-usage allowance.
- Import charges cover the run's own time, not the time it waited in the queue.

### Fixed

- Deleting an account ends its paid Stripe subscription.
- A top-up paid in another currency is credited, and a webhook that cannot be credited fails instead of being dropped.
- A stale Stripe read can no longer overwrite a newer subscription state.
- A user with a lapsed past-due subscription is sent to pay rather than to a second subscription.
- A plan change uses Stripe's price as the paid plan unless a downgrade is pending.
- Runs resume after a worker restart when their queue job is still there.
- A queued run is cancelled only when its queue has been idle twice.
- A stop request during an importer retry backoff is honoured.
- An importer run clears its previous failure kind when it starts again.
- Startup no longer registers jobs after a shutdown has begun.
- Tasks set to repeat every N days run every N days rather than N-1.
- Tasks scheduled for a preferred hour keep that hour on the day the clocks change.
- Greenhouse work mode is read from metadata values only, so prose and negations no longer set it.
- A merged job opening keeps its row, and a throttled sweep is counted once.
- Matching waits on a profile that has no work location or job type.
- Profile countries are passed to the corpus stage as codes.
- Suggested job titles drop a leading level word.
- Malformed-path 400 responses are no longer reported to the error tracker.

## [0.47.0] - 2026-11-15

10 commits since v0.46.0.

### Added

- Preferred cities have a distance radius, 75 km by default, and hybrid and on-site job picks are held to it.
- Job postings are placed in towns, preferring the province named in the posting text.
- Dutch towns are available as places for matching.

### Changed

- ATS postings record the countries of their region, and the sweep, feed filter and matching use that record.

### Fixed

- A location written past the postcode is now placed in front of it.

## [0.46.0] - 2026-11-14

48 commits since v0.45.0.

### Added

- Feeds: Remote OK and We Work Remotely are now job sources you can sweep.
- Job platforms can be paused, which stops their tasks and defers any that would run.
- Places: pick places on your profile and in match settings, and on import tasks.
- Places: search for jobs by place, including a "remote anywhere" option, in search tasks.
- Terms: sign-up asks you to accept the current terms, and `/terms` and `/privacy` pages are published.
- Billing: each purchase sends a confirmation email, and the withdrawal waiver is asked for before any purchase.
- Getting Started: a "Connect a device" step.

### Changed

- Job-site passwords are no longer stored; you sign in on the site and your browser remembers it.
- Importer runs that search without a location are flagged and skip their import fee.
- MCP tool calls count against a per-user billing allowance.
- Telemetry sends sizes instead of text outside development.

### Fixed

- Match settings: the remote-abroad and corpus-picks fields now save.
- Importer: location is searched after it is filled, the bare place name wins over a district, and the import fee is waived only when our own location fill failed.
- Places: a lone location suggestion in another country is refused.
- Search form: pressing Enter in the keywords box after a name change, and a lost location pick, are handled correctly.

### Removed

- The GoLogin cloud browser and its leftover Browser-Use code are removed from the importer.

## [0.45.0] - 2026-11-13

110 commits since v0.44.0.

### Added

- Signups are approved automatically, and disposable email addresses are refused.
- Accounts can be suspended without being deleted, with a stored reason.
- Contractors can include remote jobs limited to other countries.
- Profiles with no roles show early match scores instead of verdicts.
- A new profile is asked what it is looking for before the dashboard.
- Nightly corpus picks for each profile, capped at three per employer, marked "found for you" on the jobs list.
- Job boards from Greenhouse, Lever, Ashby and Recruitee are swept nightly, and feed platforms support search tasks.
- A daily spend ceiling for the whole instance.
- A failed subscription renewal is flagged in the sidebar plan badge.
- Desktop imports run in parallel, one at a time per device.
- Portfolio showcase: a Services box, a Selected work order you can set, a Key skills box built from your Skills, business details and a get-in-touch section in the footer, and a plain-quotes option.

### Changed

- Credits are no longer shown to users. Running out prompts you to add extra usage.
- Extra usage is sold in euros, with prices shown as including VAT.
- Usage is charged by the model that answered, and writing-model calls weigh five times as much.
- Purchased credits move to a per-user wallet that carries over to the next period.
- Plan changes apply to the existing subscription, and subscriptions reconcile daily.
- Import failures say when Chrome fails on the user's device.

### Fixed

- The desktop app's server name is correct on every host.
- Delayed import jobs count as pending.
- Region-fenced remote postings are scored as out of reach, and fenced jobs are counted in corpus replays.
- Settings imports cannot raise the corpus pick cap above 50.
- Stripe credit packs are granted only once paid, with one purchase record per payment.
- Every billed LLM attempt counts toward the daily spend limit.
- Account flags can no longer be set through signup input.
- Feed posting dates read correctly, and null typed columns no longer block a feed filter.
- Duplicate ATS boards that differ only in slug case are merged.
- Portfolio pages give absolute URLs to link previews and search engines.
- On phones, the showcase hero fits its content and hides the more-about-me link.
- The Selected work count stays steady while an arrow scrolls.
- PNG time metadata is removed from images served publicly.

### Removed

- Credit counts and credit packs, replaced by extra usage.
- Legacy image path columns on media.

## [0.44.0] - 2026-11-10

38 commits since v0.43.0.

### Added

- Media library with platform crops and banner templates, seeded with platform presets that link to their source pages
- Portfolio site can feature roles and side projects, and side projects can have a logo on their Selected work slide
- Portfolio keeps the full CV on a private page, with selected work shown as a carousel
- MCP agents can ask to delete a profile entry, approved in two steps
- Importer logs in with a username-only login and waits for the emailed code

### Changed

- Portfolio opens with featured work, with the rest of the page shortened, and the showcase is restyled with a picture beside its header
- Sign-in notes that the password is optional for code-only sign-ins
- Media library originals have their own budget

### Fixed

- Images served publicly have their EXIF data stripped
- MCP uploads are accepted on their signed link alone, without the API key, and `.eml` files are accepted
- Entries hidden from the site are kept out of the public portfolio data
- Media budget checks and version links use the storage location of each item, and archive restores run inside the budget lock
- Media usage is read through the caller's transaction in billing
- Importer carries on when a job tab redirects while it reads the page
- Importer keeps password fields out of its logs

## [0.43.0] - 2026-11-07

27 commits since v0.42.0.

### Added

- Dribbble and Glassdoor keyword search URL templates now ship as data, so they can be updated without a code change.

### Changed

- Gemini 3.x models now use thinking levels and no longer receive sampling parameters, which matches what the provider accepts.
- MCP application questions are now sent to the employer's wording, not a paraphrase.
- Security and dependency updates: zod 4.6.7, better-auth 1.7.15, Sentry 11.7.0, postal-mime 4.0.8, dotenvx 2.38.2, the npm minor and patch group, and patches for sharp, vite, vitest, hono and transitive packages.

### Fixed

- Importer dismisses cookie banners before filling the search form, and only treats a dismissal as done once it has taken effect.
- Search-page extraction states what it returns when a page has no listings, instead of failing without explanation.

### Removed

- Unused environment variables and the legacy production environment were removed from the tree.

## [0.42.0] - 2026-11-03

3 commits since v0.41.0.

### Changed

- Writing and translation now use Gemini 3.8 Flash by default.

## [0.41.0] - 2026-11-03

10 commits since v0.40.0.

### Added

- Roles have a work mode, printed in brackets after the place and worded to suit each resume template
- Role projects can be switched off the portfolio site

### Changed

- A role that a page break would split moves to the next page when that leaves room

### Fixed

- A role's TECH line stays with its last bullet across a page break
- Profile export includes every column it previously dropped
- Profile export and import carry a role's headline and company blurb

## [0.40.0] - 2026-11-02

56 commits since v0.39.0.

### Added

- Accepted applications take the job's own stages, so the pipeline matches the role.
- Business tab on your profile for your own company, with a city, an activity description, and translatable activities.
- Projects and side projects have a role field, so you can state your part in each one.
- Portfolio showcase layout, which themes can pick.
- Show or hide each project's technologies on your public site, and choose where they print.
- Copy an answer from the texts list on an application.
- Agents can rewrite your profile's title, headline, summary, and About Me through MCP.
- Anonymous applications send documents and AI chat output without your name, and the PDF reader flags any text that still names you.
- The assistant chat can be answered by the agent behind a feature flag, with its steps streamed as it works.

### Changed

- An application is recorded as read when it is read without your name, for anonymous applications.

### Fixed

- Public portfolio pages render only the profile they show.
- The anonymous portfolio version no longer shows your contact details.
- Portfolio meta separators keep the space before them.
- Technology tags survive both export and import.
- A tag tool accepts an empty list.
- Copy buttons switch to a check mark once they have copied.
- The assistant reads before it answers, and flags replies that claim actions the turn did not perform.
- The assistant's tool-call cap holds within a round, not only between rounds.
- Streamed agent runs count cached tokens once.
- Deleting a profile row also removes its version overrides and translations.

## [0.39.0] - 2026-10-11

51 commits since v0.38.0.

### Added

- Side projects can print on a template that does not list them, and templates say which optional sections they print
- Connected AI agents (MCP) can manage resume versions, including deleting one with a safeguard
- Job matches show pay-fit columns, and match config lets you set the pay fit
- Matching finds the job skills a profile is taken to have
- Skill ontology records and proposes the level from which each skill is taken for granted
- Ontology can apply a reviewed plan of rulings in one pass
- Show or hide a role's technologies on the resume, CV and site, and mark individual skill and technology chips as hidden from part of the resume, CV or site

### Changed

- Tailoring runs its review on its own model, Gemini 3.8 Flash by default, and the review sees the page and protects a line
- Tailoring holds no line for a skill taken for granted, and skill matching leaves those skills out
- Jobs that pay below your ask are hidden from matches and the digest
- Tailoring tells the review which lines the coverage guarantee holds for

### Fixed

- A newly published library version now renders
- Deleting a resume version no longer puts its items on every version
- A side project held off resumes only on a review must is brought back
- Tailoring sheds extra musts from the best-scored lines only, not all of them
- A role's tech line is ranked by what the posting is about
- Tailoring keeps a skill group the posting names and a long role's bullets
- Tailoring resolves the job's skill names through the graph for evidence
- An edit made while a row's previous save was in flight is no longer lost
- The AI cheat sheet covers the application's whole history

## [0.38.0] - 2026-10-06

60 commits since v0.37.0.

### Added

- Applications now show "Position closed" as an end status alongside interview rounds
- Numbered rounds replace interview stages for clearer hiring process tracking
- Recruiter name displayed beside company on applications
- Certificate version tags to distinguish resume vs CV variants
- Ability to include selected references on tailored job resumes
- Workbench counts on application tabs and job info beside application status
- Visual indicator on Resume tab when no document is recorded
- AI agents can now reposition profile entries via MCP
- Background work (matching, searches) pauses for inactive accounts
- Match scoring via TypeSafe's Jev LLM with detailed score factors stored
- Skill matching powered by Jev when enabled (SJS_LLM_SKILL_MATCH_PROVIDER)
- Key facts now lead with next step and people involved
- Alternative wordings for role positions in profile
- Separate pricing inputs for salary vs freelance rates
- Visual indicator when AI responses are served from cache
- Drag-to-reorder for application texts

### Changed

- AI change history now displays tag changes and reorders as lists instead of diffs
- Match recommendations sourced from score value instead of stored separately
- Matcher receives company information for improved scoring accuracy

### Fixed

- Applications remain open when job ads are removed after applying
- Digest entries preserved at temperature 0 when rounds are moved
- Matcher correctly receives company name instead of job board name
- Referees' email and phone excluded from public resume exports
- Trim requests now allowed through job description rules
- Version diffs shown only when "Show changes" is explicitly clicked
- Bullet scoring evaluates complete text instead of first 80 characters
- Consistent "Not selected" label in UI instead of "rejected"
- Certificate issuer spacing corrected
- Entry digest reading fixed for entries with rounds as facts

## [0.37.0] - 2026-09-28

10 commits since v0.36.1.

### Added

- Application notes now appear on the timeline; the notes list has been removed
- Long application entries are digested with key facts kept current
- Write a new text version directly from advice in one click
- Telemetry now displays trace input and output, shows matched jobs and scores, and names all steps by their function
- Langfuse integration uses a dedicated Groq API key

### Fixed

- LLM regenerations now receive fresh answers and properly retry responses that fail schema validation
- Prompt variables now register under names that Langfuse can fill
- Initial text versions are now labeled as drafts, whether from a connected app or from advice

## [0.36.1] - 2026-09-28

2 commits since v0.36.0.

### Fixed

- Fixed ESM bundle to properly support bundled CommonJS dependencies
- Fixed preview environment to register prompts with its own keys instead of dev's

## [0.36.0] - 2026-09-28

84 commits since v0.35.0.

### Added

- Certificates: upload files, set expiry dates and credential IDs, link to skills
- Direct timeline logging in AI chat with undo support
- Langfuse telemetry for model calls, import runs, job matches, and worker sessions
- Langfuse golden set experiments with automated scoring dashboards
- Form accessibility: bind labels to input fields

### Changed

- Vitest upgraded to 5.x
- Rank fusion is now the default project merge strategy
- Stricter CI: svelte-check fails on warnings and state_referenced_locally references
- Prompt placeholders now use {{name}} syntax for Langfuse

### Fixed

- Certificate files no longer cached
- Importer child processes now trace correctly
- Profile creation/import errors display details
- Admin skill graph search stays focused
- Home page marks saved and passed jobs correctly
- Interview source links now show target questions
- Job page displays assistant edits
- Assistant editor remounts after changes
- Task notifications navigate to detail pages
- Dialogs close on outside clicks
- Eight session state reference bugs

### Removed

- Contact-info widget
- /api/verify-turnstile endpoint

## [0.35.0] - 2026-09-25

4 commits since v0.34.0.

### Added

- Show which app connected with each API key

### Fixed

- Release process now accepts uncommitted changelog entries for the version

## [0.34.0] - 2026-09-25

82 commits since v0.33.0.

### Added

- Profile quota enforcement and reasoning token pricing; model calls now charge to their calling user
- Reciprocal rank fusion function for search and project retrieval behind feature flag
- Signup funnel analytics tracking on public pages
- Project retrieval golden set with offline replay capability and export
- Ranked profile gap list showing gaps beside completeness score
- Tailoring: let applicants place job-only skill words in their own groups and surface hidden skills marked as preferred by the job
- Admin ability to mark filter values that a platform does not offer
- Assistant features: agent-driven section reordering and entry visibility control (show hidden, add already-hidden)
- Before-and-after diff view for rewritten text changes
- Work location translatable text and translation display alongside English on both surfaces
- Importer model helper charging to task owner; opt-in job_match_history pruning; LLM reasoning token pricing at output rate
- Importer repair loop on LangGraph with Postgres checkpoints; named prompts with fingerprints from OSS

### Changed

- Project rankers fused behind `SJS_PROJECT_RETRIEVAL_MERGE` feature flag
- AI chat retrieval queries now built in a single module
- Job_match_history prune moved to opt-in scheduler on worker

### Fixed

- Migration checker now detects failed schema pushes and compares extension column types
- MCP no longer suggests deleting text versions
- Email verification mail now sent when user changes their email
- Job page status label display on application button
- Session type correctness and admin matcher page `state` variable shadowing
- Filter picker now supports multi-select for hours and employment types; saved logins list restored in re-import
- Profile import legacy achievement title handling; email relay, debug API and Stripe webhook access past session gate
- Chrome host-gateway mapping removed on deployed boxes; Docker containers run as node user instead of root
- Importer agent repair loop and CLI failure handling; prettier and eslint compliance in cloud's own code
- Matcher job ID array handling and npm ci lockfile consistency

### Removed

- Seven unused prompt templates
- Job import API (inoperative since May)
- Change-email callback no longer invoked by better-auth

## [0.33.0] - 2026-09-23

82 commits since v0.32.1.

### Added

- AI chat tracks accepted applications in pipeline comparisons and preserves applicant decisions in summaries
- Assistant can see applicant-provided directives, salary expectations, and now adjust match preferences
- Changes feed shows request IDs, indicates which request approved each change, links to affected rows, and supports undo for text creations and adds
- Importer can apply filters to controls not visible in accessibility tree; offers direct LLM extraction fallback when templated extraction fails
- LLM writing and extraction calls now failover to alternate provider if primary fails
- Matcher reports when scoring is paused rather than just stopping
- Skills golden set for validating extraction accuracy against hand-labelled data

### Changed

- Removed salary_expectations table; salary now handled as part of profile data
- Completed TypeScript migration: eliminated all production `any` types for full type safety
- Retired eslint linting ratchet; backlog reduced to zero
- Activities preserve proposal title, type, and date when edited by assistant
- Response cache can be disabled by measuring scripts for accurate baseline scoring

### Fixed

- Gemini LLM compatibility: response schema now passes zod 4.5+ validation
- Resume tailoring applies correct language version for all export targets
- Translated CVs tagged with their own language in metadata
- E2E tests correctly expect directives on pages with limited permission grants
- Golden baseline matcher handles independent repeats correctly
- Importer reports dropped filters caught at match time instead of as missing
- Failed AI calls no longer mask as successful
- Resume imports coerce numeric fields correctly
- Dead /discover links repointed; navigation links resolved to typed routes
- Security updates: 20 alerts cleared in @xmldom and 8 other dependencies

## [0.32.1] - 2026-09-18

13 commits since v0.32.0.

### Fixed

- Admin feedback page: resolve attachment links and render attachments with merged badge and subscriber count
- Skills editor: fix state management for category editors to key by category instead of position
- Profile wizard: fix state management for section open rows to key by row instead of position
- Jobs: prevent CountrySelect from crashing on Enter and secure re-import endpoint behind authorization gate
- Monitoring: warnings now reach Sentry as breadcrumbs
- Profile export: download files named after the profile
- Interview: report failed reorders instead of silently reverting
- Resume import: delete only the specified education row instead of all degrees

## [0.32.0] - 2026-09-18

62 commits since v0.31.0.

### Added

- Public portfolio site served from profile data
- Applications can carry their own name
- Resume tab split into sections with per-job skill switching
- "Awaiting contract" as a status option
- AI: record capabilities proposed and sources retrieved per turn
- AI: reserve evidence budget floor for retrieved sources
- AI: shorten long job postings to fit with other evidence
- About Me field for profile bios
- CV: print referee role with name, add contact details and translated position
- Cover letters initiated via MCP
- Text versioning: request a version to become active
- Matcher golden dataset for release gatekeeping
- Smoke test recording and pre-release validation

### Changed

- AI: order prompt blocks for cache hits; display token savings
- Importer: hoist static prompt above page dump for performance
- Profile schema: remove unused city and region columns

### Fixed

- Profile: reserve base template names as version slugs
- Profile: make portfolio a base template
- Uploads: fix profile deletion with NULL type handling
- LLM: handle rate limits with millisecond wait times
- AI: render prompts with LangChain; refuse unfilled placeholders
- AI: include references and education in prompt output
- Applications: preserve line breaks in activity entries
- Account: gate metered work at account level
- Text: don't treat line-ending changes as new versions
- Worker: validate account access before matching/importing
- Deployment: prevent empty backup directory from aborting deploy

## [0.31.0] - 2026-09-08

4 commits since v0.30.0.

### Added

- Letter editor can now commit versions to the text history

### Changed

- Reduced AI chat debug retention in preview environment to 7 days

### Fixed

- Fixed pre-deploy dump pipeline to properly run its corruption check

## [0.30.0] - 2026-09-08

15 commits since v0.29.0.

### Added

- MCP: ability to start stories or cheat sheets that don't exist yet
- Admin dashboard now prices costs from AI chats instead of credit charges
- Application nudges for employers who have gone quiet
- MCP: read and write application text versions
- Application text composer now auto-grows
- Application pipeline now ranked by priority (what needs you) instead of date added

### Changed

- Job matching performance improved by not overriding compact profile blob
- Worker refactored to register periodic jobs instead of hand-managing timers

### Fixed

- Demo mode no longer scores jobs
- Job matching now scores consistently and excludes salary rows
- Application text editor no longer records review requests as applicant messages
- Skills reorder mode now closes after saving
- Groq cached input tokens are now recorded

### Removed

- Legacy file-uuid path for entity images

## [0.29.0] - 2026-09-05

13 commits since v0.28.0.

### Added

- Simplified sign-in flow to ask one focused question instead of multiple steps

### Changed

- Removed unused "add mode" from import task fields, simplifying the import interface
- Import suggestions now consistently read sign-in page configuration from a centralized location

### Fixed

- Upload security: prevent directory traversal when sibling directory names share a prefix
- Import suggestions now properly execute on the connected device
- Removed four unused API endpoints (two unguarded) and restricted sign-in page configuration changes to site owners only
- Importer: prevent unattended runs from waiting indefinitely for human input

## [0.28.0] - 2026-09-04

10 commits since v0.27.0.

### Added

- Import: search for job boards with suggestions ranked by site reliability, plus ability to add new unsupported boards
- Import tasks now run on connected devices
- Company names displayed in the applications list
- Alternative wordings for profile scalar fields
- Version labeling for saved inline edits

### Performance

- LLM response cache moved to Redis

### Removed

- Unattended import-task generation: tasks are no longer created for a profile behind the user's back, only proposed on demand by "Suggest searches for me"
- Removed unused langchain meta-package

## [0.27.0] - 2026-09-01

7 commits since v0.26.3.

### Added

- Warn when a profile's skills match almost no job postings

### Fixed

- Matcher now references shared eligibility gate rule instead of duplicating logic
- Worker no longer bundles OSS billing stubs when cloud overlay is available

## [0.26.3] - 2026-09-01

5 commits since v0.26.2.

### Fixed

- Setup checklist now remains visible even when matching performs poorly
- Matcher now considers languages applicants speak
- Applicants' own imports now correctly handled in matching validation
- Admins can now toggle debug screenshots while impersonating users

## [0.26.2] - 2026-08-31

4 commits since v0.26.1.

### Added

- Backfill job skills for postings where extraction returned nothing

### Fixed

- Extract job skills from prose postings in any field

## [0.26.1] - 2026-08-31

3 commits since v0.26.0.

### Fixed

- Importer now recovers with Enter when a submit click leaves the query unapplied

## [0.26.0] - 2026-08-31

14 commits since v0.25.2.

### Added

- Import tasks now support custom sites
- Job platform management: add and delete platforms with referential integrity checks
- Document uploads now accept images
- Job platforms now have explicit owners

### Changed

- Database: file references are now indexed foreign keys

### Fixed

- Import: validate browser_provider and reject non-public importer URLs
- Admin: preserve form values on save and use dropdown lists for status/type
- Assets: serve only publicly referenced files
- Scripts: discover ops scripts by their imports
- Docker: Chrome can reach the app; importer browser isolated from database
- Importer: honor task-specific search URLs over platform defaults

## [0.25.2] - 2026-08-30

8 commits since v0.25.1.

### Added

- Skill ontology: show a concept's other edges beside the row being judged
- Automatic database trigger for skill_relations edits

### Fixed

- Profile: project row refreshes after detail-tab edits save
- Skill ontology: apply the four decisions the audit left open
- Skill ontology: reject edges the audit found and stop proposing dead ones
- Skill ontology: enforce substitutability requirement for related proposals

## [0.25.1] - 2026-08-29

2 commits since v0.25.0.

### Added

- npm shortcuts for corpus proposers and checks

### Changed

- Template override field now collapses when not configured

## [0.25.0] - 2026-08-28

10 commits since v0.24.0.

### Added

- Profile fields can override their presentation on specific templates
- Admin section now explains what relations mean and their usage
- Tailoring counts technology lines when calculating page layout
- Ontology proposals include full vocabulary for better suggestions

### Fixed

- Long text previews now scroll instead of being clamped
- HTML entities no longer stored for user-typed characters
- Improved authentication with centralized admin access control
- Ontology export no longer truncates at 65536 bytes
- Ontology duplicate detection recognizes "-ing" as a suffix
- Ontology imports reject aliases conflicting with target vocabulary

## [0.24.0] - 2026-08-27

85 commits since v0.23.1.

### Added

- Skill ontology graph: export, import, transfer between environments, full visualization with search and zoom
- Skill graph review queue with audit for self-contradictions and approval workflows
- Graph semantics: second parents, "related" relations, typed directional relations between concepts, parent categories rooted by domain
- Compound skill management: split entries with covers relation, mint from job posting corpus, validate category coverage
- Ontology-backed skill matching with alias resolution and transitive graph reduction
- Resume headline in share page OpenGraph title and description
- Multi-language CV support: translate language names and locations
- Extract job posting headers from pasted text and suggest missing details
- Copy application entries into project files and code
- Achievement popup autosave while typing
- Interview transcript gaps and participant names in AI chat context
- Show which agency handled each application
- Tailoring: restore single dropped items until page won't fit more
- Inline diff preview for short edits

### Changed

- Skill expansion now uses ontology exclusively instead of fallback
- Match retrieval unions semantic search instead of fallback behavior
- Skill categorization asks about category directly
- Admin pages clarified for ontology management

### Fixed

- Resume printing shares settings and settle step with page counter
- Stop surfacing required skills already displayed on page
- Reject workflows have dedicated state instead of null
- Clash refusals provide recovery options
- Batch approvals guard against cycles
- Autosave respects user input when browser restores fields
- File references validated against schema
- Duplicate skill detection by suffix
- AI chat names participants and shows agency source
- Match scoring resilient to event stream interruption

### Removed

- Unused `score_job_match` response field

## [0.23.1] - 2026-08-24

**8 commits since v0.23.0.**

### Changed

- Demo profile cloning now copies job matches from the source for improved performance

### Fixed

- Silent failures in file reaper and render bypass
- Escape blur, dismissal loop, and stale handle issues in importer

## [0.23.0] - 2026-08-23

### Added

- 2 commits since v0.22.0.
- MCP agents can now create applications and attach files
- Agents have direct access to the review queue via MCP

## [0.22.0] - 2026-08-23

9 commits since v0.21.0.

### Added

- Comprehensive user guide pages covering interview prep, salary negotiation, job matching, credits, data export, resume management, and connecting your own AI via MCP

### Fixed

- Search form no longer clears when Escape is pressed unintentionally

## [0.21.0] - 2026-08-23

2 commits since v0.20.1.

### Added

- Assistant now answers capability questions by consulting the entire ability registry instead of just the current page, providing more complete information about available features

## [0.20.1] - 2026-08-23

2 commits since v0.20.0.

### Fixed

- Fixed registration gate incorrectly blocking in-process signups
- Fixed job region classification gaps

## [0.20.0] - 2026-08-23

13 commits since v0.19.2.

### Added

- Daily automatic email pruning to enforce data retention policies
- Age-capped pre-deploy database dumps
- Disconnected devices and dead tunnel runs now classified as distinct failure categories
- Failure causes tracked separately from error messages for better diagnostics

### Changed

- Importer recovery now resumes by content instead of file position after interruptions
- Worker monitoring watches for silence instead of elapsed time
- Run phases structured as steps rather than log prose
- Prettier configuration now includes upload source files

### Fixed

- Watchdog failure detection no longer treats automatic guesses as evidence
- Cleanup of orphaned upload rows left behind by past deletions

## [0.19.2] - 2026-08-23

9 commits since v0.19.1.

### Fixed

- Client Sentry error tracking now reads DSN from dynamic environment variables
- Non-UUID asset requests now return 404 instead of 500 errors
- Matcher now accepts fractional match scores
- Matcher profile now exports successfully on the first batch

## [0.19.1] - 2026-08-23

### Fixed

- Overwrite import no longer deletes data the archive cannot restore. Importing
  a profile-scope archive erased the profile's applications, cover letters,
  interview answers, STAR stories and cheat sheets — none of which that archive
  carries — because the delete pass ran for every import while the restore ran
  only for full-account ones. Separately, every overwrite import cleared the
  salary expectations table, which an earlier release stopped exporting but left
  the importer deleting; archives taken before that change restore those rows
  again, and newer ones leave the table to settings import/export.

## [0.19.0] - 2026-08-22

9 commits since v0.18.0.

### Added

- Open registration, email verification, and account erasure with grace period
- Ability to park applications until a specified date
- Application status management via assistant and MCP
- Capability self-grading tier system for improved queue decidability

### Changed

- Review interface now displays changes as unified diffs

### Fixed

- Profile validation now enforces baseline requirements at save time
- Profile saves now reject when baseline has changed since load
- Capabilities now properly reject HTML entities in document-bound text

## [0.18.0] - 2026-08-20

13 commits since v0.17.0.

### Added

- MCP now pages the pending queue and indicates withheld results
- Job and application capabilities now accessible via MCP
- Profile reads can retrieve documents and activity stream
- Read permissions grading lets you control what each API key sees
- Read operations report which permissions they require
- Undo guard prevents removing changes that later operations depend on

### Changed

- MCP parent list rendering now matches tool contract specifications
- Parent name matching is consistent across profile access paths
- MCP reads now flow through the same tools that handle writes

### Fixed

- Stop requesting approval for no-op profile changes
- Improved worker command for yamllint compatibility in CI

## [0.17.0] - 2026-08-20

39 commits since v0.16.0.

### Added

- Document application tracking: template and language are now recorded
- Interview stories linked to their associated projects
- Role project pages with tabbed layouts
- Written notes support as a project source
- GitHub App integration to scan private repositories into profiles
- Automatic CV content suggestions from repository scans
- Technology chip proposals based on repository metadata
- Repository URL integration and workflow for work-experience projects
- Code questions answerable as project achievements
- Auto-fill side-project fields from GitHub repository data
- Translatable fields on role projects

### Fixed

- Assistant text rewrite bug that would consume the text it replaced
- Authentication bypass in internal rendering (now fail-closed)
- Installation ownership validation before storage
- Production environment security: separate keypair and fresh secrets
- Worker overwriting committed lockfile on restart
- Container key provisioning for environment decryption
- Internal-render secret provisioning

## [0.16.0] - 2026-08-17

6 commits since v0.15.0.

### Added

- Profile editing for role, projects, achievements, and technologies
- Passkey prompt detection to prevent login interruption
- Auth passkey failure type in import tasks

### Changed

- Profile text fields now expand to fit content
- Profile now tracks all user changes, not just assistant suggestions

### Fixed

- Assistant threads now report what happened to their proposed edits

## [0.15.0] - 2026-08-17

17 commits since v0.14.0.

### Added

- Import tasks now back off and notify when stuck at a platform login screen
- Jobs automatically age out stale entries
- Importer records a machine-readable failure cause for every failed run

### Fixed

- Import task auth-block notifications now display the task name
- Profile form accepts blank optional number fields
- Trigger-run script uses the scheduler's search-URL fallback
- Search form improved to prevent accidental filter application from misplaced clicks
- Importer now correctly reports runs as partial when it drops a requested filter

## [0.14.0] - 2026-08-16

11 commits since v0.13.0.

### Changed

- Upgraded ioredis to version 6 with RESP2 wire protocol pinning in queue connections
- Upgraded BullMQ to 6.1.0

### Fixed

- Region classification now properly handles two address families and stops counting non-places

## [0.13.0] - 2026-08-16

10 commits since v0.12.0.

### Added

- Assistant can now modify skills on profiles

### Changed

- Updated dependencies: dotenvx 2.21.0, jsdom, @types/uuid, and numerous minor/patch updates

### Fixed

- Security: patched nanoid vulnerability (GHSA-2v37-7h3g-55p8)
- Fixed build script compatibility with dotenvx 2's async-only API
- Fixed profile version slug references not persisting when version is renamed

## [0.12.0] - 2026-08-15

16 commits since v0.11.0.

### Added

- MCP capability registry served to agents outside the app
- Assistant change tracking with undo for all edits
- Assistant can edit profile sections from any page, add or hide entries, and work with sections not currently visible on the page

### Changed

- Profile sections consolidated to a single write path

## [0.11.0] - 2026-08-13

47 commits since v0.10.12.

### Added

- Tailor resume content per job application—choose which experience items to include
- Preview and recommend which resume version to send for each job
- Dedicated resume tailoring workspace tab
- Show semantic skill matches in job listings
- Full profile export and import (applications, CV templates, documents)
- Allow CV-only items to earn placement on tailored resumes

### Changed

- Tailored resumes fit actual page layout instead of estimates
- Experience and skills compete for space based on tags and relevance pricing
- Skill groups adapt to individual job requirements
- Track when tailored versions were created

### Fixed

- Stop offering documents that cannot be sent
- Prevent suggestions from exceeding page capacity
- Keep skill groups with matched skills on tailored resumes
- Fix false skill credits for items already on page
- Improve tailoring UI text contrast
- Reorder tailoring diffs by document content
- Better login error message formatting
- Show skills matched to omitted resume roles
- Various tailoring calculation and layout fixes

### Removed

- `os_contributions` database table

## [0.10.12] - 2026-08-10

1 commit since v0.10.11.

### Added

- Login blocks that aren't recognized by built-in rules are now classified using an LLM fallback for better accuracy

## [0.10.11] - 2026-08-10

1 commit since v0.10.10.

### Fixed

- Login now recognizes Upwork's wrong-password error message and captures a screenshot when the account is blocked

## [0.10.10] - 2026-08-10

2 commits since v0.10.9.

### Added

- Login now clearly indicates when a password is rejected and records unknown authentication blocks
- Importer counts input events while typing, for improved tracking

## [0.10.9] - 2026-08-10

3 commits since v0.10.8.

### Added

- Record container image versions in tunnel diagnostics
- Identify container images that lag their app code

### Fixed

- Importer resilience for handling degenerate accessibility trees

## [0.10.8] - 2026-08-09

2 commits since v0.10.7.

### Fixed

- Fixed UK region rule incorrectly claiming Ukraine, and closed gaps in country-name coverage

## [0.10.7] - 2026-08-09

4 commits since v0.10.6.

### Fixed

- Fixed bundling of ops scripts that use relative paths to reference app source

### Removed

- Removed dead test-html-utils script

## [0.10.6] - 2026-08-09

2 commits since v0.10.5.

### Changed

- Importer now uses V2 search-form identifier by default

### Fixed

- Importer no longer incorrectly reports successful overlay dismissals as failures

## [0.10.5] - 2026-08-09

1 commit since v0.10.4.

### Fixed

- Improved importer reliability by dismissing overlays that obstruct click targets

## [0.10.4] - 2026-08-09

1 commit since v0.10.3.

### Fixed

- Importer now properly dismisses blocking overlays on the keywords-URL path

## [0.10.3] - 2026-08-09

7 commits since v0.10.2.

### Added

- Search-URL templates for Upwork and keywords across job platforms

### Fixed

- Importer no longer reports lost searches as successful runs
- Importer handles field value swaps and focus-based form submission
- Importer re-resolves targets when popup dismissal triggers re-renders

## [0.10.2] - 2026-08-08

15 commits since v0.10.1.

### Added

- Importer now dismisses popups that intercept clicks
- Tunnel tracks and traces upstream CDP response IDs for improved diagnostics

### Fixed

- Security: esbuild vulnerability (GHSA-67mh-4wv8-2f99)
- Fixed skill-expansion memory usage with LRU cap
- Fixed default providers for writing and translation to use Gemini when configured
- Fixed production environment configuration for writing/translate provider and embeddings
- Fixed ioredis dependency declaration (now explicitly declared instead of relying on bullmq)
- Bullmq updated to 6.0.7

## [0.10.1] - 2026-08-07

6 commits since v0.10.0.

### Added

- Canada now available as its own region

### Fixed

- Fixed 53 region classification gaps discovered in testing
- Fixed changelog entry formatting

## [0.10.0] - 2026-08-07

Approximately 70 commits since v0.9.0.

### Added

- Job location region gap reporting for geographic awareness
- Assistant can now edit job skill lists
- Grant plan and shared devices from admin invite form
- Enhanced AI chat: location context, activity entries, copyable conversation IDs
- Chat-based activity proposals with automatic extraction and tracking
- Application overview shows offer status and standing summary
- Rate limiting on AI generation endpoints
- Type-checking gate for build scripts

### Changed

- Database schema simplified: dropped unused ai_chat_templates column
- Migration history squashed; schema now reproducible from migration files
- Prettier is the standard formatter, enforced by CI
- Production image includes bundled CLI scripts
- Assistant proposals redesigned for visibility; contracts are now target-free
- Applications payload optimized (activities shipped per-user, not broadcast)
- Billing: provider cost table mirrored to cloud overlay

### Fixed

- Security: Portfolio XSS vulnerability (user content now escaped before rendering)
- Security: Device API keys encrypted at rest
- Job location classification (US cities, remote forms, edge cases)
- Gemini model: thinking tokens no longer starve answer generation
- Null structured parse errors handled gracefully
- Billing model pricing visibility and cache accounting
- Assistant conversations scoped to their profile
- Application summaries re-extracted when model changes
- Database: direct-connection URL validation (loud failure)
- Deploy: script re-execution safety (runs from private copy)
- Deploy: fetch failures now reported with details
- Worker: production .env file correctly read
- Importer: work arrangement classification preserved

### Removed

- Eight unused dependencies
- Prisma-era build scripts (superseded by Drizzle migration)
- verify-prompt-templates validation script

## [0.9.0] - 2026-08-03

68 commits since v0.8.0.

### Added

- Standing per-application summary, kept up to date as you add to its history
- AI assistant can compare an application against the rest of your pipeline,
  including offer terms and response deadlines
- Unified Activity timeline merging records and documents into one stream
- Activity composer for managing application history and notes
- AI proposal editing with multiple edits per turn, each shown as its own card
- Editable job skill pills inline in job listings
- Job skill category picker in the add-skill popover
- Profile-only skills that match internally but stay off exported documents
- Manual job title editing for user-created jobs
- Evidence context preservation in AI revision turns
- AI assistant on the applications list can compare and rank across everything
  in progress

### Changed

- Activity record metadata now derived automatically from application content
- Importer's cookie/CMP dismissal handling improved with frame-aware autoconsent execution

### Fixed

- Profile-only skills now correctly included in job matching
- Add-skill popover no longer closes unexpectedly on open
- High-severity dependency security vulnerabilities
- FontAwesome package suite aligned to v7
- TypeScript 7 compatibility

## [0.8.0] - 2026-07-31

44 commits since v0.7.2.

### Added

- Upload multiple files on the documents tab
- AI-assisted STAR story builder for interview preparation
- Conversational AI editor in profile cheat sheets
- Paste job postings to auto-extract and review fields
- Extract .eml email attachments for AI context
- Unified AI Send across cover letters, questions, and stories (draft or advise mode)
- "AI is working…" status indicator on text editors
- Replay conversation turns in AI chat

### Changed

- Profile side-project link now displays repository URL
- Consolidated profile field definitions
- Autosave sends only changed fields
- AI uses unified context provider across all generations

### Fixed

- AI answer assistant advises rather than drafts on "how do I" questions
- STAR auto-drafting no longer triggers for advice questions
- Job region misclassification and currency extraction
- File upload size limit increased for larger documents
- Gemini model configuration on preview environment
- OCI manifest support in container registry

## [0.7.2] - 2026-07-28

10 commits since v0.7.1.

### Added

- Unified texts composer with interactive interview records

### Fixed

- Eliminated pre-hydration auth 405 errors with per-client rate limit bucketing
- Resolved bootstrap restore and login flakiness in development environments

## [0.7.1] - 2026-07-27

2 commits since v0.7.0.

### Changed

- Updated uuid to 14.0.0 and brace-expansion to 1.1.16

## [0.7.0] - 2026-07-27

34 commits since v0.6.5.

### Added

- Interviews tab to record and manage interview details for each application
- Interview records are now incorporated as context when generating application materials
- Ability to edit job descriptions with automatic re-parsing and score updates
- Automated daily cleanup of old importer telemetry and AI chat payloads

### Changed

- Jobs now score immediately upon re-parsing instead of requiring a separate trigger
- Matches are flagged for re-scoring rather than deleted, preserving data for recovery

## [0.6.5] - 2026-07-26

96 commits since v0.6.4.

### Added

- Documents system: upload, extract, and summarize project documents; attach to projects and cite them in cover letters and AI answers
- Semantic RAG project retrieval: AI matches your real projects to job requirements
- Application Q&A editor with version history, grounding feedback, and intent-aware AI assistance
- Unified message composer: ask the AI or write your own with context retention for better suggestions
- Semantic skill matching with optimized embeddings
- Drag-reorder and version-specific visibility for achievements and technologies
- AutoGrowTextarea for dynamic form fields
- Paste-extract for application questions with AI review and duplicate detection
- "Review all" triage sweep for answered questions
- Document storage quotas enforced per plan

### Changed

- AI answer calibration now tailors response length to question scope
- Question editor unified with cover-letter timeline interface
- Texts list is browse-only; editing moved to dedicated item page
- Manually-added jobs now support enrichment and re-parsing

### Fixed

- Revised answers now correctly become the live answer
- Failed persist actions now surface to users instead of silently failing
- AI letter feedback markdown sanitized to prevent XSS
- Semantic skill matching threshold tuned to real embeddings
- Resume PDF text width and margins preserved
- Resume structured-template badge positioning
- Transitive dependency security vulnerabilities

## [0.6.4] - 2026-07-14

2 commits since v0.6.3.

### Added

- Confirmation when overwriting resume translations

### Changed

- Improved spellcheck language hints
- Improved database performance by removing redundant indexes

## [0.6.3] - 2026-07-14

2 commits since v0.6.2.

### Changed

- Improved database query performance by adding indexes to frequently-accessed query paths and foreign key cascades.

## [0.6.2] - 2026-07-14

2 commits since v0.6.1.

### Fixed

- Profile deletion now cascades properly and matcher skips deleted owner profiles to prevent orphaned data

## [0.6.1] - 2026-07-14

13 commits since v0.6.0.

### Added

- Database-backed resume/CV templates with generic renderer
- A branded CV template for modern resume design
- Multi-language resume export with inline translation editing
- AI-powered auto-translation for profile fields and resume content
- Locale-aware PDF export and download
- Per-version contact controls and per-technology tags
- Work experience headline field
- Support for separate LLM providers for translation and user-facing writing

### Fixed

- Print layout white gaps in a branded CV template
- Search form timeout handling when clickAt events occur during submission

## [0.6.0] - 2026-07-11

1 commit since v0.5.96.

### Added

- Opt-in `npm run llm:smoke` test for real-API LLM validation across all features (email parser, importer filter, resume parser, AI chat)

## [0.5.96] - 2026-07-11

2 commits since v0.5.95.

### Fixed

- Capped Groq reasoning effort for GPT-OSS to prevent empty JSON responses
- Increased token budget for importer filter-opener to support reasoning models

## [0.5.95] - 2026-07-11

2 commits since v0.5.94.

### Changed

- Replaced deprecated Groq Llama-4-Scout model with Gpt-oss-120b

## [0.5.94] - 2026-07-10

2 commits since v0.5.93.

### Fixed

- Admin reconcile now successfully unjams the importer queue
- Added desktop worker watchdog to prevent tunnel hangs from jamming the queue

## [0.5.93] - 2026-07-10

4 commits since v0.5.92.

### Added

- Version tags, cloning, and notes for skill categories

### Fixed

- Work-location preference is now considered in match scoring
- Stale profile snapshots are refreshed to maintain accuracy

## [0.5.92] - 2026-06-28

2 commits since v0.5.91.

### Fixed

- Add button in interview empty state now opens the menu
- Pre-deploy backups now rotate and are integrity-checked

## [0.5.91] - 2026-06-28

2 commits since v0.5.90.

### Added

- Admin controls to reset per-user run limits and billing usage

## [0.5.90] - 2026-06-28

2 commits since v0.5.89.

### Changed

- Import search filters now distinguish between source-applied and local-only filters
- Importer now gates source filters and applies local experience filtering for better import performance

## [0.5.89] - 2026-06-28

2 commits since v0.5.88.

### Added

- Staff archive and delete tools on job detail page

### Fixed

- Auto-cancel runs stuck in queued state with no worker pickup

## [0.5.88] - 2026-06-27

2 commits since v0.5.87.

### Fixed

- Browser View now automatically displays when job imports are started externally
- Tunnel form fields now maintain focus correctly during login attempts

## [0.5.87] - 2026-06-27

2 commits since v0.5.86.

### Added

- Display intervention controls in a bottom bar below the import browser view

### Fixed

- Fix OTP entry in importer by properly focusing the target field

## [0.5.86] - 2026-06-27

2 commits since v0.5.85.

### Fixed

- Shared-credential tasks now correctly pin to owner device; fixed device coupling validation

## [0.5.85] - 2026-06-27

2 commits since v0.5.84.

### Added

- Demo importers can now use shared creator credentials
- Demo mode now provides a read-only browser view

### Changed

- Release image builds now run on the self-hosted runner

## [0.5.84] - 2026-06-27

2 commits since v0.5.83.

### Added

- Open Browser / Browser View button now displays based on import run state

### Fixed

- Improved handling of provider rate limits by respecting retry-after headers

## [0.5.83] - 2026-06-27

2 commits since v0.5.82.

### Fixed

- Demo templates can be seeded via the admin UI; provisioning is hardened to self-heal

## [0.5.82] - 2026-06-27

16 commits since v0.5.81.

### Added

- Demo invite links with auto-login and device sharing
- Seed demo templates via in-database profile cloning
- Semantic skill-matching embedding layer (disabled by default)
- Link to how-it-works guide on profile creation
- Hourly automatic demo-link cleanup in worker

### Changed

- Move applications status box to top with one-tap quick updates
- Matcher uses semantically-expanded profile skills for improved matching

### Fixed

- Shorten profile-version relation keys to prevent PostgreSQL identifier truncation

## [0.5.81] - 2026-06-16

2 commits since v0.5.80.

### Added

- Job platform and view-details call-to-action per job in digest

## [0.5.80] - 2026-06-15

14 commits since v0.5.79.

### Added

- In-app user guide with contextual links to dashboard pages, accessible from the user menu
- Top Matches as a first-class filter with infinite scroll (replacing hidden sort)
- Collapsible device setup instructions
- Ability to view which devices are shared with each contact

### Changed

- Filter bar layout with improved spacing and control distribution

### Fixed

- Device setup toggle refresh behavior

## [0.5.79] - 2026-06-15

8 commits since v0.5.78.

### Added

- Device connection wizard with live status for new API keys
- One-link invites for sharing device keys
- Per-device and per-sharee import rate budgets with device tracking

### Fixed

- pdf-parse handling in Vite SSR builds

## [0.5.78] - 2026-06-13

10 commits since v0.5.77.

### Added

- Database-backed FX rates with day/month/year display on salary adjustments (auto-refreshed by worker)
- Manual reordering for side-projects and work-experience lists (defaults to date order)

### Changed

- Profile section renamed from "Account" to "Profile Settings"

### Fixed

- PDF cache revalidation ensures regenerated exports serve immediately

## [0.5.77] - 2026-06-10

19 commits since v0.5.76.

### Changed

- Upgraded frontend dependencies: pdf-parse (2.4.5), Font Awesome icons (7.2.0), Marked markdown parser (18.0.5), and Svelte build tooling (7.1.2)
- Upgraded backend dependencies: Commander (15.0.0), TypeScript (6.0.3), Node types (25.9.2), and GitHub Actions for Docker and Python
- Updated Docker base image to Ubuntu 26.04 with enhanced CI build configuration
- Multiple minor and patch version updates across both frontend and backend

### Fixed

- Applied security patches to xmldom, underscore, and defu
- Resolved remaining Dependabot security alerts in development tooling
- Optimized CI workflow by skipping commitlint validation for Dependabot PRs

## [0.5.76] - 2026-06-10

2 commits since v0.5.75.

### Added

- Age-decay ranking algorithm for Top Matches to prioritize recently-updated job postings
- Debug and operations endpoints for match-stats data access

## [0.5.75] - 2026-06-09

1 commit since v0.5.74.

### Fixed

- UI: Floating AI launcher no longer obscures page content

## [0.5.74] - 2026-06-08

1 commit since v0.5.73.

### Fixed

- Container image publishing now uses a single manifest instead of an OCI index with provenance

## [0.5.73] - 2026-06-07

50 commits since v0.5.72.

### Added

- Auto-generate import tasks from profile + preferences with plan-based scheduling
- Auto-assign user's browser device to generated import tasks
- Inline enable/disable for import tasks on overview page
- Import task readiness gates with UI indicating missing setup steps
- Auto-promote job proposals when they become runnable
- Runnability-tiered auto-import top-up with grouped task list
- Keep auto-task login_mode in sync with platform on recompute
- Docker image security scanning (dockle + grype vulnerability scans)
- CI: PR description validation, general-checks workflow (yamllint, hadolint, lint-git), commitlint enforcement

### Changed

- Import task UI: reordered active toggle first, improved pill layout
- Digest: render job attributes (type, experience, location) as label pills
- sjs-browser moved to submodule architecture

### Fixed

- Docker security scan fatal-level exit handling
- Release script: keep dev server available during release
- Release: properly reflect manual :latest image promotion

### Removed

- In-tree sjs-browser source and CI (replaced by submodule)

## [0.5.72] - 2026-06-06

48 commits since v0.5.71.

### Added

- Personal AI assistant with persistent conversation history
- Manual application creation with linked job
- Drag-and-drop reordering for achievements
- Automated dependency updates via Dependabot
- Release and unit test CI workflows

### Fixed

- Kysely 0.28.17 production build issues (direct dependency declaration, bundle externalization)
- Docker base image reverted to Ubuntu 22.04
- E2E test failures (stale routes, dynamic job heading, strict-mode tab locators)
- Interview cheat-sheet heading rendering (h1/h2)
- Credentials auto-selection for import tasks
- Safe-markdown URL sanitizer scheme denylist bypass

### Changed

- Node runtime upgraded from 22-slim to 26-slim
- Resume/CV on-screen content widened to match PDF width
- AgentChat panel grows while typing, collapses on Esc/outside-click
- Importer refactored for better testability with new unit tests
- Search form refactored and simplified
- Matcher and browser modules refactored
- Multiple dependency updates (vite 6.4.1→8.0.16, vitest 2.1.9→4.1.0, langsmith 0.5.20→0.7.5, @fortawesome/free-brands-svg-icons 6.7.2→7.2.0, wait-on 8.0.5→9.0.10, plus 63 additional npm minor/patch updates)

## [0.5.71] - 2026-05-28

1 commit since v0.5.70.

### Added

- Per-credential Chrome profile directories on the NAS for improved session isolation

## [0.5.70] - 2026-05-28

3 commits since v0.5.69.

### Added

- Freelance vs employment income preview

### Changed

- Tunnel now sends platform-profile ID to the client

## [0.5.69] - 2026-05-28

1 commit since v0.5.68.

### Fixed

- Prevented screenshot captures from being taken while input is active

## [0.5.68] - 2026-05-27

1 commits since v0.5.67.

### Changed

- Moved WebSocket envelope traces to debug level to reduce cloud log verbosity

## [0.5.67] - 2026-05-27

2 commits since v0.5.66.

### Fixed

- Eliminated GlitchTip error monitoring noise from array casting and 404 scanner activity

### Changed

- Completed job/profile column naming consistency in matcher module

## [0.5.66] - 2026-05-27

2 commits since v0.5.65.

### Fixed

- Client log forwarding now waits for authentication before sending
- Email digest preferred hour no longer locks to a specific period

## [0.5.65] - 2026-05-27

2 commits since v0.5.64.

### Added

- Enhanced importer logs with steps, source, audience, step ID, and metadata columns; added cross-process tunnel log forwarding for improved run debugging

## [0.5.64] - 2026-05-27

9 commits since v0.5.63.

### Added

- Mid-senior aliases for the mid search filter

### Fixed

- Search filters: hours_commitment now correctly opens employment-type and job-type popups
- Form configuration: improved reliability with better popup detection, state verification, and timeout handling

## [0.5.63] - 2026-05-27

4 commits since v0.5.62.

### Fixed

- Modal portal positioning to <body> and dim overlay cut-off
- Chromium dependencies installation in production Docker image
- Form commit URL change validation

## [0.5.62] - 2026-05-26

1 commit since v0.5.61.

### Added

- Admin tool to clear unsupported_filters from the platform detail page

## [0.5.61] - 2026-05-26

1 commit since v0.5.60.

### Fixed

- Form configuration no longer marks openers as failed on transient click errors

## [0.5.60] - 2026-05-26

1 commit since v0.5.59.

### Fixed

- Form config now remembers and avoids previously failed LLM-suggested field openers

## [0.5.59] - 2026-05-26

1 commit since v0.5.58.

### Fixed

- Fixed excessive scanning time in form configuration direct-fallback mode

## [0.5.58] - 2026-05-26

1 commit since v0.5.57.

### Fixed

- Form configuration now correctly handles missing values in widgets during retry attempts

## [0.5.57] - 2026-05-26

2 commits since v0.5.56.

### Changed

- Display version information in the app header and debug API for preview and production environments

## [0.5.56] - 2026-05-26

1 commit since v0.5.55.

### Fixed

- Importer screenshots are now properly mounted and accessible in production app and worker containers

## [0.5.55] - 2026-05-26

2 commits since v0.5.54.

### Added

- Debug API endpoint to retrieve importer screenshots with debug-key authentication
- Screenshot capture and storage for importer debug runs

## [0.5.54] - 2026-05-26

2 commits since v0.5.53.

### Changed

- Admin: search_page_url is now editable on the job platform detail page

## [0.5.53] - 2026-05-26

1 commits since v0.5.52.

### Added

- Settings import and export functionality

### Changed

- Refactored export endpoint from /export to /data

## [0.5.52] - 2026-05-25

4 commits since v0.5.51.

### Added

- Importer handles a site's verification page

### Fixed

- Auto-save no longer creates feedback loops from internal property reads
- Fallback-applied filters no longer incorrectly marked as unsupported
- Importer improved to prefer exact-name matches when resolving filters

## [0.5.51] - 2026-05-25

1 commit since v0.5.50.

### Fixed

- Chrome process now automatically respawns if it exits unexpectedly

## [0.5.50] - 2026-05-25

9 commits since v0.5.49.

### Added

- Manual browser button and entrypoint for opening pages
- Auto-selection of latest credentials when adding tasks
- Optional platform_id filtering for suggestions with new suggest-task npm script
- LLM opener fallback in search form when chip-label heuristic misses

## [0.5.49] - 2026-05-25

2 commits since v0.5.48.

### Fixed

- Recorder no longer falsely records values as missing for unsupported filters or heuristic-applied values

## [0.5.48] - 2026-05-25

3 commits since v0.5.47.

### Changed

- Job type filter split into separate hours commitment and employment type filters for more granular search control

### Fixed

- Search form now waits for network idle after filter option clicks to improve stability

## [0.5.47] - 2026-05-24

2 commits since v0.5.46.

### Fixed

- Importer now falls back to the oldest api_key when no tunnel device is connected
- Typing recovers from Proxy-timeout errors on focus clicks

## [0.5.46] - 2026-05-24

1 commit since v0.5.45.

### Changed

- Input field clicks land toward the center of the field

## [0.5.45] - 2026-05-24

1 commit since v0.5.44.

### Fixed

- Search form now correctly handles Tab key submission without dismissing autocomplete suggestions

## [0.5.44] - 2026-05-24

3 commits since v0.5.43.

### Changed

- Import suggester: keywords now default to lowercase

## [0.5.43] - 2026-05-24

1 commit since v0.5.42.

### Changed

- Debug screenshot capture now uses X11 (scrot) instead of Chrome's CDP queue

## [0.5.42] - 2026-05-24

3 commits since v0.5.41.

### Changed

- Test suite runs in one-shot mode without waiting for input
- sjs-browser watchdog now handles beta channel updates consistently with bootstrap
- sjs-browser reverted persistent CDP WebSocket connections while maintaining /json dedup optimization

## [0.5.41] - 2026-05-24

1 commit since v0.5.40.

### Added

- Tag-based beta channel — Docker images are now tagged with both `:latest` and `:beta` for easy beta testing

## [0.5.40] - 2026-05-24

1 commit since v0.5.39.

### Changed

- Faster release builds by skipping Docker image rebuilds when sources haven't changed

## [0.5.39] - 2026-05-24

2 commits since v0.5.38.

### Fixed

- Fixed search_page_url backfill migration ordering to execute in correct sequence

## [0.5.38] - 2026-05-24

12 commits since v0.5.37.

### Added

- Theme auto-mode syncs with OS theme changes
- Importer-agent accepts tasks driven by platform search_page_url
- Profile filter in importer-agent admin create form
- Beta channel for sjs-browser bootstrap auto-updates

### Changed

- Task detail logs wrap long messages to their own line on mobile with row dividers
- Importer-agent default system prompt refreshed for current importer state
- Search-form text-fallback parity and improved keyword matching
- Importer uses persistent CDP WebSocket connection through sjs-browser sessions

### Fixed

- Importer-agent admin list now correctly orders iterations
- Search-form importer click-target selection improved
- Desktop importer retries on Patchright CDP assertion crashes

### Removed

- PLATFORM_FILTER_CARDINALITY override

## [0.5.37] - 2026-05-23

79 commits since v0.5.36.

### Added

- Task auto-save with undo functionality (replaces manual Save/Cancel)
- Experience level filter for job search
- Location URL and timezone fields in profile editor
- Upwork "expert" alias and single-cardinality filter support
- Server-side filter computation in suggest flow to prevent duplicates
- Direct-apply chip filters (radio/checkbox support)

### Changed

- Task URLs display as read-only in task detail (removed inline editing)
- Suggest flow navigates to new tasks on accept instead of appending
- Suggest task notes now show role/title instead of match explanation
- Profile lists ordered by sort field then start date
- Search form now uses dynamic form-fill instead of URL-template synthesis
- Search filters: split category and value aliases for clarity
- Importer now records unsupported filters instead of observed filters
- Theme Switcher spacing improved in inline variant
- Interview prep category pills more visually distinctive

### Fixed

- Task runs no longer blocked when only platform_id is available
- Upwork search context handling in filter interactions
- CDP key-press race condition in tunnel text input
- Login flow CDP reconnection on a typing focus miss
- Typing diagnostic crash on missing __name variable
- LinkedIn password field focus miss recovery
- AchievementsList svelte:window component placement
- Full-time filter misclick option scoping
- Import tasks duplicate key handling
- Search-form filter option scoping and click-to-expand detection robustness

### Removed

- Manual Save/Cancel buttons from task editor
- Inline URL editing capability from task detail
- Login-URL detection logic (now uses platform.search_page_url)
- Per-platform observed-filters signal (replaced with unsupported-filters)

## [0.5.36] - 2026-05-12

2 commits since v0.5.35.

### Fixed

- Make database migration 0027 (Directus) idempotent to ensure safe re-application

## [0.5.35] - 2026-05-12

2 commits since v0.5.34.

### Fixed

- Fixed six pre-existing Drizzle-flavored type errors

## [0.5.34] - 2026-05-12

50 commits since v0.5.33.

### Added

- Platform Discovery: Admin feature to discover and configure platforms before running jobs, with login and cancellation support
- Preset-driven job picker: Two-step flow (select platform → pick preset) replaces manual URL entry; includes custom URL option for any platform
- Multi-select and structured filters in picker: Filter by sort_by, time_posted, work_location, job_type with multi-select support on matching platforms
- Reusable Collapsible component for advanced filters with improved UX

### Changed

- Discovery start flow moved to platform edit page
- Job picker URL workflow: read-only display with edit toggle, per-field Save/Cancel buttons
- Per-platform search presets now use curated multi-URL pools instead of single template
- Add-task form simplified with two-step platform/preset picker
- Admin menu now includes link to Platform Discovery

### Fixed

- Zod dual-package issue in worker discovery
- Under-configured suggestion-accept tasks
- Platform discovery run cancellation flow
- Configure-credentials link visibility in discovery UI

### Removed

- Legacy Directus tables from schema

## [0.5.33] - 2026-05-10

18 commits since v0.5.32.

### Added

- Job Platforms admin section with platform list, edit pages, and complete audit history
- Job Platforms navigation entry in the Admin sidebar
- 7 new vetted platforms expanded in the suggestion pool and curated collection
- "Preview results" link on each suggestion card for immediate job search feedback
- Activation-funnel event tracking and platform usage analytics to Umami
- Platform signal collection (Phase 1) recorded on task import completion
- Profile-aware AI suggestions tailored to first import tasks
- "Try a sample search" feature with Cloud as the default platform option
- Re-evaluate tracking on frame navigation events

### Changed

- Job platform suggestion list now uses database-driven configuration for easier curation
- Admin job-platforms list displays clickable platform names for direct editing
- AI chat automatically backfills and populates collected_data on first use and during profile creation
- Expanded AGENTS.md documentation for collected_data flow in AI features

### Fixed

- SSR rendering and stale-state warnings on /home?created=true redirects
- First-impression UX issues from preview audit
- Release script robustness for interrupted releases and registry cleanup

## [0.5.32] - 2026-05-09

3 commits since v0.5.31.

### Added

- Display matched skills in job import view
- Identify logged-in users in analytics

## [0.5.31] - 2026-05-08

1 commit since v0.5.30.

### Changed

- Tunnel relay APIs now resolve shared devices using the preferred device selection method

## [0.5.30] - 2026-05-08

1 commit since v0.5.29.

### Fixed

- Importer now automatically selects a shared device when a task has no pinned device assigned

## [0.5.29] - 2026-05-08

3 commits since v0.5.28.

### Changed

- Improved typing task detection with polling and retry
- Enhanced database migration error handling during deployments with drizzle-orm migrator

## [0.5.28] - 2026-05-08

4 commits since v0.5.27.

### Added

- Bootstrap auto-update feature for sjs-browser with automatic watchdog monitoring
- Devices UI now mentions bootstrap auto-update capability

### Changed

- Build-version environment variables renamed
- Minisign installation now uses upstream binaries instead of package manager

## [0.5.27] - 2026-05-08

7 commits since v0.5.26.

### Added

- Cryptographic signing for sjs-browser releases

### Changed

- Match scores now trigger immediately upon import, appearing within seconds
- Rebranded release artifacts from tunnel-client to sjs-browser

## [0.5.26] - 2026-05-06

3 commits since v0.5.25.

### Fixed

- Tunnel IPC no longer corrupts envelope types during response routing
- Login error handling now properly surfaces automation failures

### Changed

- Tunnel now uses coordinate-based clicking for improved site compatibility
- Terms of Service classifier has been refined for better accuracy

## [0.5.25] - 2026-05-05

1 commit since v0.5.24.

### Added

- Debug run API now exposes `stripped_html` field for search tasks

## [0.5.24] - 2026-05-05

2 commits since v0.5.23.

### Fixed

- LLM output-validation failures in importer are now treated as non-fatal, improving resilience when processing task data with Groq and other LLM providers

## [0.5.23] - 2026-05-05

7 commits since v0.5.22.

### Fixed

- Drizzle `date()` columns no longer wrapped in `new Date()` — fixes silent type/data mismatches in profile forms (education, side projects, work experience), application tracking, and job-import endpoints
- ProfileDisplay now handles nullable strings and `unknown` jsonb values from Drizzle without crashing
- Various queryRaw call sites returning correct array types
- Schema circular-ref between profiles ↔ profile_versions resolved via explicit `PgTableExtraConfigValue[]` annotation

### Internal

- svelte-check error count: 603 → 51 errors (multi-pass cleanup across types, queryRaw, schema/template alignment, Buffer/Icon/Sidebar imports)
- `getEnv()` now uses TS overloads to narrow return type by call shape
- ioredis import simplified (dropped obsolete CommonJS-ESM compat shim)

## [0.5.22] - 2026-05-03

1 commit since v0.5.21.

### Changed

- Middle-click interactions now route through tunnel for better OS-level focus handling, with Playwright fallback

## [0.5.21] - 2026-05-03

5 commits since v0.5.20.

### Added

- Credential password editing

### Fixed

- Multi-credential support and related test failures
- Tunnel mode focus handling with xdotool for proper OS focus routing

### Changed

- Device-connection widget styling with green status icon and Connected pill indicator

## [0.5.20] - 2026-05-03

1 commit since v0.5.19.

### Fixed

- Fixed 0011 journal migration to properly handle timestamps above 0010

## [0.5.19] - 2026-05-03

3 commits since v0.5.18.

### Changed

- Dashboard now restricts top matches to those scoring 70 or higher

## [0.5.18] - 2026-05-03

13 commits since v0.5.17.

### Added

- Full job details on imported job rows
- Tunnel device picker in new-task form
- Contact-shared credentials in new-task form
- Source URLs on skipped/error import items
- Importer captures detail-page URLs for skipped/error run items

### Changed

- Improved handling of slow multi-step logins with post-username polling

### Fixed

- Profile export: corrected education relation naming
- Pagination button search scoping in containers

## [0.5.17] - 2026-05-02

1 commit since v0.5.16.

### Fixed

- Verification emails now correctly match to runs using the same credential

## [0.5.16] - 2026-05-02

1 commit since v0.5.15.

### Fixed

- Importer now includes platform_profile_id when loading search tasks

## [0.5.15] - 2026-05-02

2 commits since v0.5.14.

### Added

- Unit tests for credential and device coupling

### Fixed

- Credential save for contacts

### Changed

- Consolidated credential save buttons

## [0.5.14] - 2026-05-02

21 commits since v0.5.13.

### Added

- Credential sharing feature: users can share individual credentials with other accounts via a share modal with visual badges to indicate shared credentials
- Credential-shares service with backend schema, API endpoints, and validation rules
- Unit tests for credential-shares service
- Backend support for platform_profile_id in search_tasks

### Changed

- Centralized preferred-device rule for tunnel status
- Hardened share-cascade error handling for credential shares

### Fixed

- Restricted credential-share listing to owner (access control)
- Fixed "My device" button not highlighting when selected
- Fixed device-share notification links to point to /jobs/import/devices

## [0.5.13] - 2026-05-02

13 commits since v0.5.12.

**Added**

- `trigger-run` CLI command for queueing imports without authentication

**Changed**

- Improved importer robustness with better click recovery and page state handling
- Optimized page recovery by remapping titles instead of full reload
- Enhanced click handler with button parameters and improved strategy dispatch
- Refactored to use Playwright exclusively for middle-click operations
- Rebased production environment to use preview encryption keypair

**Fixed**

- Fixed platform detection for country-code subdomains
- Fixed crash on page 2 with improved recovery handling
- Fixed navigation preference in search results

## [0.5.12] - 2026-05-01

3 commits since v0.5.11.

### Added

- Show devices shared with you on the /jobs/import/devices page

### Fixed

- Fixed preview environment credentials encryption

## [0.5.11] - 2026-05-01

1 commit since v0.5.10.

### Changed

- Increased request body size limit to 10M for deployed environments

## [0.5.10] - 2026-05-01

7 commits since v0.5.9.

### Changed

- Tunnel operations now support device pinning for screencast, VNC, and keyboard input
- Improved tunnel UI with better browser-view integration for search-task operations
- Input operations (type/clear/submit) now use OS-level keystrokes for better reliability
- Text input and URL navigation now route through the importer for consistent behavior
- Worker now properly handles dashboard pending actions during intervention

## [0.5.9] - 2026-04-29

3 commits since v0.5.8.

### Added

- New `/api/debug/queue` endpoint and `debug-queue` script for inspecting task queue and run state

### Fixed

- Release cleanup no longer fails when no old images match the filter

## [0.5.8] - 2026-04-27

1 commit since v0.5.7.

### Fixed

- Fixed deployment cleanup failing when no old container images match

## [0.5.7] - 2026-04-27

12 commits since v0.5.6.

### Added

- Rich text editor with bubble menu for inline formatting in letters
- Password change option in account settings
- Linkify utility for notes

### Changed

- Letter content now uses full-featured Tiptap markdown editor instead of plain textarea
- Letter editor always displayed but read-only by default
- Email digest job titles link to Smart Job Seeker detail pages
- "Cheat Sheet" renamed to "Interview Cheat Sheet"
- "AI generated" renamed to "AI assisted"
- Application status system and notes interface redesigned

### Removed

- Follow-up and thank-you letter types

### Fixed

- Editor layout and spacing in read-only mode

## [0.5.6] - 2026-04-26

3 commits since v0.5.5.

### Changed

- Browser provider configuration option renamed from 'local' to 'tunnel' for clarity

### Fixed

- Fixed Glitchtip debug script query: corrected org slug, sorting, and filtering

## [0.5.5] - 2026-04-26

4 commits since v0.5.4.

### Added

- Debug API endpoint and infrastructure for inspecting remote importer runs
- BuildKit cache cleanup in release and deploy scripts

### Fixed

- Desktop importer now retries on startup crash (up to 3 attempts)

## [0.5.4] - 2026-04-25

2 commits since v0.5.3.

### Fixed

- Worker now respects user profile timezone with proper fallback cascade

## [0.5.3] - 2026-04-25

5 commits since v0.5.2.

### Changed

- Dashboard home sections reordered with restyled import tasks and updated configuration headings
- Docker builds now use BuildKit with --pull flag for improved performance and cache freshness

### Fixed

- Fixed billing page overlay path following route restructuring

## [0.5.2] - 2026-04-25

17 commits since v0.5.1.

### Added

- Encrypt platform credentials at rest with SJS_CREDENTIALS_KEY environment variable
- Configurable time format (12h/24h) with automatic timezone detection
- Cheat sheet type for workbench

### Changed

- Renamed "letters" to "texts" throughout the application
- Renamed "Import Config" to "Job Import" and "Import Jobs" to "Import Tasks"
- Restructured application and job detail pages with improved styling
- Redesigned job import interface with status pills and improved spacing
- Enhanced dashboard layout and timeline presentation

### Fixed

- Improved importer validation and data quality
- Simplified importer stop reason messages

### Removed

- Reasoning field from job details and importer matcher

## [0.5.1] - 2026-04-24

### Added

- Live clock display in settings page

### Fixed

- Timezone display on scheduling pages

## [0.5.0] - 2026-04-24

### Changed

- Removed `/dashboard` prefix from all app routes for cleaner URLs
- Renamed "API Key" to "Device Key" throughout the UI and error messages
- Devices tab now uses a desktop icon

### Fixed

- Resume version `?version` query param now works for logged-in profile owners
- Public access checkboxes on resume version page now update correctly after saving
- Feedback page 500 error (Prisma-to-Drizzle migration leftover)
- Feedback file attachments not rendering (wrong relation name)

## [0.4.113] - 2026-04-24

4 commits since v0.4.112.

### Changed

- Improved import section icons, labels, and date formatting
- Refactored importer to use forked child processes for more robust job cancellation

### Fixed

- Fixed importer stop operations getting stuck

## [0.4.112] - 2026-04-23

1 commit since v0.4.111.

### Changed

- Worker container now receives email environment variables for proper email configuration

## [0.4.111] - 2026-04-23

1 commit since v0.4.110.

### Added

- Deploy script: interactive deployment picker, ~N syntax support, and improved Docker cleanup

## [0.4.110] - 2026-04-23

1 commit since v0.4.109.

### Changed

- Broadcast secret in preview environment configuration is now stored unencrypted

## [0.4.109] - 2026-04-23

2 commits since v0.4.108.

### Fixed

- Verification emails are now always stored in admin inbox, even for unknown tokens

### Changed

- Broadcast targets are now stored unencrypted

## [0.4.108] - 2026-04-23

4 commits since v0.4.107.

### Added

- Email webhook broadcast system for event-driven delivery
- Rich digest email template with send-now button and skill matching
- Sent emails admin page with outbound email logging and audit trail
- Score color utilities for consistent visualization

## [0.4.107] - 2026-04-22

2 commits since v0.4.106.

### Added

- Display running task progress message on task list cards

## [0.4.106] - 2026-04-22

1 commit since v0.4.105.

### Fixed

- Runs stuck in stopping state now automatically recover after 2 minutes

## [0.4.105] - 2026-04-22

4 commits since v0.4.104.

### Added

- 15-second timeout to CDP connections to prevent indefinite hangs

### Changed

- Import task display improvements: clock icon for queued status and schedule time in the status pill

### Fixed

- Cancel checker now properly detects 'stopping' status

## [0.4.104] - 2026-04-22

1 commit since v0.4.103.

### Added

- Task list cards now display the next scheduled run time

## [0.4.103] - 2026-04-22

3 commits since v0.4.102.

### Added

- Preferred time and timezone support for search task scheduling

## [0.4.102] - 2026-04-22

10 commits since v0.4.101.

### Added

- Account settings page for managing email address and timezone
- Email digest customization: set preferred send time, timezone, and recipient email
- Database schema migrations for account settings and email digest features

### Changed

- Email digest UI: improved schedule widget and layout
- Release process: now aborts if database schema has unmigrated changes
- Build optimization: free dev container resources during release builds

### Fixed

- Docker build compatibility: removed --cpus flag that required buildx

## [0.4.101] - 2026-04-22

2 commits since v0.4.100.

### Added

- Email digest profile database migrations

## [0.4.100] - 2026-04-22

4 commits since v0.4.99.

### Added

- Email digest notifications for job matches with corresponding worker loop

### Changed

- Import task scheduling now uses longer intervals (weekly and bi-weekly)

## [0.4.99] - 2026-04-22

1 commit since v0.4.98.

### Added

- Cloud billing overlays in the application

## [0.4.98] - 2026-04-21

1 commit since v0.4.97.

### Fixed

- VNC tab focus now correctly brought to front on new tabs in all modes

## [0.4.97] - 2026-04-21

1 commit since v0.4.96.

### Fixed

- Logs overlay scrolling and auto-scroll to bottom functionality restored

## [0.4.96] - 2026-04-21

2 commits since v0.4.95.

### Changed

- Improved browser view popup with copy feedback, transparent logs, and overlay controls

## [0.4.95] - 2026-04-21

1 commit since v0.4.94.

### Fixed

- OTP code submission now properly triggers input events and skips disabled buttons

## [0.4.94] - 2026-04-20

1 commit since v0.4.93.

### Fixed

- Cookie banner dismissal now requires exact match for short patterns

## [0.4.93] - 2026-04-20

1 commit since v0.4.92.

### Fixed

- Magic link detection now properly waits for SPA rendering and supports additional patterns

## [0.4.92] - 2026-04-20

1 commit since v0.4.91.

### Fixed

- Device status now correctly updates when switching to tunnel mode

## [0.4.91] - 2026-04-20

2 commits since v0.4.90.

### Fixed

- Import task page UI: continue button, credential delete, and add button functionality
- Auto-clear skip_first flag after successful importer run

## [0.4.90] - 2026-04-20

2 commits since v0.4.89.

### Fixed

- Fixed platform_id field references in login URL save and scheduler

## [0.4.89] - 2026-04-20

2 commits since v0.4.88.

### Fixed

- Browser view now displays correctly for GoLogin cloud mode

## [0.4.88] - 2026-04-20

2 commits since v0.4.87.

### Added

- noVNC static files for tunnel VNC viewer

## [0.4.87] - 2026-04-20

1 commit since v0.4.86.

### Added

- Post-build verification for worker bundle

## [0.4.86] - 2026-04-20

1 commit since v0.4.85.

### Fixed

- Fixed worker crash related to Sentry build-time dependencies

## [0.4.85] - 2026-04-20

5 commits since v0.4.84.

### Changed

- Completed migration of importer worker from Prisma to Drizzle ORM

### Fixed

- Fixed duplicate key error and improved log loading behavior in browser popup
- Fixed matcher toISOString crash when converting database query date strings
- Resolved importer Drizzle migration issues

## [0.4.84] - 2026-04-20

2 commits since v0.4.83.

### Fixed

- Fixed Drizzle relation name mismatches in Svelte templates

## [0.4.83] - 2026-04-19

1 commit since v0.4.82.

### Fixed

- Fixed date formatting crash in profile/full export

## [0.4.82] - 2026-04-19

2 commits since v0.4.81.

### Fixed

- Fixed date formatting crash when Drizzle returns date strings

## [0.4.81] - 2026-04-19

2 commits since v0.4.80.

### Changed

- Externalized @babel dependencies from worker build

## [0.4.80] - 2026-04-19

2 commits since v0.4.79.

### Fixed

- Fixed CJS/ESM conflicts in production builds

## [0.4.79] - 2026-04-19

1 commit since v0.4.78.

### Fixed

- Restore Docker build caching in release script to improve build performance

## [0.4.78] - 2026-04-19

2 commits since v0.4.77.

### Fixed

- CJS/ESM module conflicts in Docker builds and SSR bundle
- Docker build caching performance

## [0.4.77] - 2026-04-19

2 commits since v0.4.76.

### Fixed

- Sentry CJS/ESM conflict in production builds

### Changed

- Externalized import-in-the-middle from SSR bundle

## [0.4.76] - 2026-04-19

1 commit since v0.4.75.

### Fixed

- Fixed CJS/ESM conflict with bullmq by externalizing it from the SSR bundle

## [0.4.75] - 2026-04-19

2 commits since v0.4.74.

### Added

- Drizzle migrations are now included in production Docker images

## [0.4.74] - 2026-04-19

2 commits since v0.4.73.

### Fixed

- Initial Drizzle migration failing on existing databases

## [0.4.73] - 2026-04-19

1 commits since v0.4.72.

### Fixed

- Fixed environment variables not being passed to drizzle-kit migrations during deployment

## [0.4.72] - 2026-04-19

2 commits since v0.4.71.

### Changed

- Completed migration from Prisma to Drizzle ORM in frontend and removed Prisma from backend

## [0.4.71] - 2026-04-19

6 commits since v0.4.70.

### Changed

- Migrated database ORM from Prisma to Drizzle across frontend and backend, with all queries converted to native Drizzle

## [0.4.70] - 2026-04-18

1 commit since v0.4.69.

### Changed

- Externalize Prisma runtime from worker bundle for improved performance

## [0.4.69] - 2026-04-18

2 commits since v0.4.68.

### Changed

- Externalized cheerio from SSR bundle for improved performance

## [0.4.68] - 2026-04-18

1 commit since v0.4.67.

### Changed

- Bundled @prisma packages in worker build

## [0.4.67] - 2026-04-18

1 commit since v0.4.66.

### Changed

- Pin Prisma to exact versions for improved deployment consistency

## [0.4.66] - 2026-04-18

4 commits since v0.4.65.

### Changed

- Pinned Prisma packages to exact versions
- Switched to pre-built Docker images from registry

## [0.4.65] - 2026-04-18

2 commits since v0.4.64.

### Changed

- Deploy tag argument is now optional and defaults to the latest tag

### Fixed

- Deploy now uses --no-cache to prevent stale Prisma client

## [0.4.64] - 2026-04-18

2 commits since v0.4.63.

### Added

- Reusable CopyButton component with clipboard feedback

### Changed

- Improved devices page

## [0.4.63] - 2026-04-18

3 commits since v0.4.62.

### Added

- GlitchTip/Sentry error tracking across app, frontend, and worker

### Fixed

- PDF generation loading indicator now reflects actual progress

## [0.4.62] - 2026-04-18

### Changed

- Split requireCredits into separate module for clean OSS/cloud separation

## [0.4.61] - 2026-04-18

2 commits since v0.4.60.

### Added

- Billing implementation for cloud deployments with volume mount overlay support

## [0.4.60] - 2026-04-18

1 commit since v0.4.59.

### Changed

- Improved resume/CV page: always show regenerate button and group downloads

## [0.4.59] - 2026-04-18

2 commits since v0.4.58.

### Added

- Admin file browser page

## [0.4.58] - 2026-04-18

6 commits since v0.4.57.

### Added

- Adminer database management tool

### Changed

- Renamed file storage references from `directus_files` to `files`

### Removed

- Removed all Directus CMS integration

## [0.4.57] - 2026-04-17

2 commits since v0.4.56.

### Removed

- Title field from work experience achievements

### Added

- Test commands

## [0.4.56] - 2026-04-17

2 commits since v0.4.55.

### Fixed

- Fixed Patchright chromium version mismatch in Docker builds

## [0.4.55] - 2026-04-17

2 commits since v0.4.54.

### Changed

- Renamed `job_matches.job` field to `job_id` across job matcher status, jobs page, and import progress

## [0.4.54] - 2026-04-17

2 commits since v0.4.53.

### Fixed

- Fixed Docker build by making BullMQ queue instances lazy

## [0.4.53] - 2026-04-17

3 commits since v0.4.52.

### Added

- Editable invite expiry dates with a 30-day default and revoke button

### Changed

- Plan cards now display as a flat bullet list with monthly usage indicators

### Fixed

- Fixed impersonation banner being hidden behind the fixed header

## [0.4.52] - 2026-04-17

2 commits since v0.4.51.

### Changed

- Column rename migration now runs automatically in production startup

## [0.4.51] - 2026-04-17

3 commits since v0.4.50.

### Removed

- Directus CMS integration

### Changed

- File storage migrated to local filesystem
- Foreign key columns renamed for consistency across frontend and backend

## [0.4.50] - 2026-04-17

3 commits since v0.4.49.

### Changed

- Release script now atomically pushes changes with automatic rollback on failure

### Fixed

- Fixed Docker build path issue in release script
- Fixed changelog generation failing on empty commits

## [0.4.49] - 2026-04-17

1 commit since v0.4.48.

### Added

- npm scripts for dotenvx environment variable management (`env:set`, `env:set:plain`, `env:get`)

## [0.4.48] - 2026-04-16

5 commits since v0.4.47.

### Added

- Umami analytics integration with environment configuration for observability

### Changed

- Updated Caddy reverse proxy scripts for config/ → caddy/ directory rename

### Fixed

- Test environment: excluded E2E tests from unit test suite and fixed generated file permissions
- Local development: added localhost to trusted origins and fixed file ownership handling with HOST_UID/GID

## [0.4.47] - 2026-04-16

18 commits since v0.4.46.

### Added

- Browser-based E2E test suite covering signup, password reset, applications, job details, profile operations, navigation, feedback, and theme switching—23 tests across all pages
- Trusted origins support for local development testing

### Fixed

- Cookie secure flag handling in production environments
- 12 failing tests across 7 test suites

## [0.4.46] - 2026-04-15

10 commits since v0.4.45.

### Added

- Adaptive favicon that switches between dark and light variants based on current theme
- Inset mode for TabNav to enhance header background styling on tab pages
- Pending invitations section on admin users page with collapsible layout
- Support for accessing billing, contacts, and feedback pages without requiring a profile

### Changed

- Improved multi-row tabs with better back link positioning and merged styleguides
- Header dropdowns now fit content width on desktop
- Unified overlay behavior for sidebar and header dropdowns via shared state

### Fixed

- Fixed cookies.set() error that occurred after response generation
- Fixed container restart to properly apply fresh environment variables

## [0.4.45] - 2026-04-14

63 commits since v0.4.44.

### Added

- Feedback ticket system with replies, merging, and notifications
- Interactive screenshot mode and raw browser input control via Chrome DevTools Protocol
- Login mode setting for import tasks (auto/manual/none)
- Force stop and screenshot browser view functionality
- Device sharing and multi-device support with VNC relay and tunnel resolution
- Self-hosted tunnel client Docker image for NAS/home server deployments
- Security question answer field and automatic answer-filling during login
- New vs existing job status distinction in UI
- Hard ceiling on total items processed per job (3x max_jobs)

### Changed

- Dashboard layout optimized to reduce database round-trips
- Device system redesigned with "My Devices" and connected device names
- Contacts moved to user menu with API key management (rename/activate/delete)
- Email verification link extraction now scores by relevance and uses Cheerio parsing
- Import task detail page mobile layout improved
- Header positioning switched from sticky to fixed
- Device status icon simplified and verification flow routing improved

### Fixed

- Login mode toggle appearing twice in edit mode
- Stale page frame reference after keepCdpConnected intervention
- Verification code fallback after failed link navigation
- Cookie banner dismissal on CookieFirst shadow DOM sites
- Email verification misclassified as magic link
- False verification-page detection on some sites
- Auth block classification (email/2FA checks before security question)
- Cookie banner selector fallback bugs
- Login submit click detection and retry when click has no effect

## [0.4.44] - 2026-04-11

3 commits since v0.4.43.

### Added

- Claude session resume command display on importer agent detail pages

### Changed

- LLM job extraction validation now validates per-item instead of all-or-nothing

### Fixed

- Importer agent issues
- Deploy script issues

## [0.4.43] - 2026-04-11

1 commit since v0.4.42.

### Added

- Webhook verification tokens are now stored in the admin inbox

## [0.4.42] - 2026-04-11

1 commit since v0.4.41.

### Fixed

- Handle EmailConnect webhook verification requests

## [0.4.41] - 2026-04-11

2 commits since v0.4.40.

### Added

- Admin inbox page for managing inbound emails

### Changed

- Renamed verification emails to inbound emails throughout the application

### Fixed

- Click handler issue in admin inbox

## [0.4.40] - 2026-04-11

1 commit since v0.4.39.

### Fixed

- Login page waits for a site's verification page before validating form submission

## [0.4.39] - 2026-04-11

11 commits since v0.4.38.

### Added

- Desktop app connection status check
- Periodic auto-run scheduling for import tasks
- Auto-create match configuration on first visit
- Dashboard success banner after profile creation
- Live job import settings adjustment during active import
- No-jobs-imported message when no jobs have been imported

### Changed

- Getting started flow now requires skills and experience/education
- Dashboard terminology clarified throughout interface
- Mobile sidebar automatically closes when opening profile or account menu

### Fixed

- SPA login detection reliability
- Profile deletion redirect
- Edit popup closes on back navigation
- Skill reorder pill visibility threshold with fewer than 2 skills

## [0.2.0] - 2026-03-22

314 commits since v0.1.5.

### Added

**Dashboard UI Redesign**

- Unified jobs page with filter tabs replacing separate pages, redesigned job cards with score badges and save/reject functionality
- Job detail page with improved header layout and Browse All Jobs page with match scores
- Redesigned homepage with dashboard styling and invite-only signup with admin approval
- Multi-profile matcher with restructured matching pages and shared eligibility filter
- Match progress dashboard with collapsible sections on the search task page
- Redesigned filter widget with multi-select popovers and icons
- Card component migration across all dashboard pages

**Job Card UX**

- ScoreBadge component with color-coded match scores (green >75, blue 60-79)
- Save/reject toggle with visual feedback and action buttons in card footer
- Matched skills highlighting and skill match percentage display on job cards
- Match summary display with source link in expanded section
- Posted/imported date display on cards

**Search Task & Importer UI**

- Live importer status messages and log viewer with real-time SSE streaming
- Browser view with CDP screencast for tunnel and desktop mode
- Importer options: skip existing, stop after duplicates, skip first N, max jobs
- SearchTaskFields shared component for add/edit pages
- Credential management and editable search/login URLs on search task detail page
- Log level filter for search task logs
- Re-import monitor with browser view
- Admin importer logs with copy button

**Profile Management**

- JSON Resume import support
- PDF resume import with LLM extraction
- Export/import data pages with media
- Profile URL slug editing and private links with view mode
- Multi-profile support with per-profile matcher state
- Improved create profile page with unified upload/import flow
- Skills editor improvements: legend toggles, reorder, category support
- Admin user impersonation

**Authentication & Security**

- Auth route group with enforced API auth in hooks
- Magic link login support
- Invite-only signup with admin approval flow

**Infrastructure & DX**

- Switch to Patchright from Playwright for browser automation
- Switch from Resend to SMTP2GO for transactional email
- Browser Control section with `SJS_LOCAL_BROWSER_ALLOWED` env var
- HMR WebSocket proxy config for dev behind Caddy
- Production adapter-node configuration for reverse proxy
- Zod validation across routes
- Bounded queries and centralized config
- Database indexes and N+1 query fixes
- DRY refactor: shared utilities (2 rounds)

**Testing**

- DB layer tests (69 tests)
- Queue management tests (24 tests)
- Importer logic tests (71 tests)
- API route handler tests (69 tests)
- Auth layer tests (47 tests)

### Changed

- Rename DB collections: `job_searches` to `search_tasks`, `job_match_config` to `match_config`
- Rename auth tables to plural form
- Unified jobs page replaces separate matched/saved/rejected pages

### Fixed

- Fix LLM response format variations: numeric-keyed objects, JSON schema echoing, truncated responses
- Fix eligibility filter case-insensitive matching
- Fix drag-and-drop file upload
- Fix language proficiency mapping for LinkedIn imports
- Fix Prisma compound unique key name
- Fix flaky Docker detection
- Fix missing ownership checks on profile export
- Fix login form submitting credentials in URL
- Fix password reset client method
- Fix sidebar/header overlap
- Various dark theme fixes

### Removed

- Remove `classify_clickables` prompt and schema
- Remove Vercel Analytics
- Remove unused AWS SDK dependencies
- Remove dead browser-use references
- Remove admin logs page (replaced by per-task logs)

## [0.1.5] and earlier

Previous releases.
