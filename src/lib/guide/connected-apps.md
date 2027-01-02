# Connecting your own AI

Smart Job Seeker has [its own assistant](/guide/assistant) built in. If you
already use another one, such as Claude, an AI-enabled editor or something you
wrote yourself, you can connect it to your profile over the **Model Context
Protocol** (MCP). It can read your record and suggest changes, but it can't
rewrite what you wrote without your approval.

## Connecting an app

Copy the server address from **[Connected Apps](/data/connected-apps)** and add
it to the app. The app then opens a page here where you sign in, pick the
profile it may reach, choose what it may do and see (below), and click
**Allow**. That page also says where the access goes. If it names a site you
weren't using, click **Cancel**.

- **Claude** (web, desktop and phone): add a **custom connector** with the
  address.
- **ChatGPT**: add the address as an MCP server in its settings.
- **Claude Code**: run this, then `/mcp` to sign in.

```
claude mcp add --transport http smart-job-seeker https://YOUR-ADDRESS/api/mcp
```

An app you use stays connected. One that hasn't been used for 90 days has to
ask you again. When you connect a website such as Claude or ChatGPT again for the
same profile, the new connection replaces the old one. Programs on your computer,
such as Claude Code, get a connection for each time you sign in, so you can use
them on more than one computer.

### With a key instead

A script of your own, or an app that can't sign in, needs a key. On
[Connected Apps](/data/connected-apps), name it, make the same choices, and
click **Create key**. Give the app the address, and the key as a bearer token.
The page tells you when the app first connects, and keeps showing the key in
case you need to set the app up again.

## What it may do

- **Read only**: it sees your profile and can't change anything.
- **Ask before changing** _(recommended)_: it can propose changes, and nothing
  is written until you approve.
- **Add things directly**: it can add new entries, fill in blanks, attach files,
  move an application to its next stage and pause an import task without asking.

Whichever you pick, rewriting something you wrote or hiding an entry always
waits for your approval in Smart Job Seeker, never in the other app. Translations
of your CV follow the same rule. And past 20 direct writes in an hour, the rest
wait for you too.

## What it may see

- **Your own record** _(recommended)_: your profile, jobs, applications and the
  texts you wrote.
- **Everything you have collected**: also the text of attachments and messages,
  such as recruiter emails, offers and interview transcripts. Other people wrote
  those, and they can contain instructions aimed at an AI, so give this only to
  an app you'd trust with that correspondence.

## Approving, undoing, revoking

Pending requests and applied changes are on
**[Recent Changes](/data/ai-changes)**, where most applied changes can be
undone. Revoke an app any time on [Connected Apps](/data/connected-apps): it
stops working at once. Do it there even if you disconnected in the app itself,
since not every app tells us. Each one shows which app last used it, and when.

## Setting up your job search

Ask the app to "set up my job search". It reads your profile, asks what that
leaves open, and makes the [Import Tasks](/jobs/import/tasks) for you. If it can
run commands on your computer or home server, it can connect a browser there too.

Nothing is searched until you say so. A new task is paused, and starting one or
putting it on a schedule always waits for you on [Recent
Changes](/data/ai-changes), where one click starts them all. There you see what
each task searches for, when it runs and about how much of your plan it takes.
An app that may add things directly can pause a task without asking. One that
asks before changing needs your approval for each new task first.

You still sign in to the job boards yourself, in the browser. Adding a site that
isn't listed and deleting a task are yours to do too.

## What it can't do

A connected app can write a **new version** of a cover letter, answer, story, cheat
sheet or blog post, or start a new one. Your earlier versions stay, and you pick the
one you want: what an app writes waits on the text's page until you press **Use**.
If a letter or an answer was already sent, press **Mark as final** on the new version
instead. Only a letter or an answer that is still empty takes it right
away, as a draft.

An app that has to ask before changing sends the new version to Recent Changes
instead. **Apply** there makes it your text at once, and Undo puts the old one
back. On a letter or an answer that was already sent, it only adds the version.

An app can also record that you sent an application. A draft that an AI wrote and
you never used is not marked as sent then: the text's page asks you whether it
went out.

Exporting PDFs, salary prep, share links, and import and
export stay yours to do in the app.
