# Connecting your own AI

Smart Job Seeker has [its own assistant](/guide/assistant) built in. If you
already use another one, such as Claude, an AI-enabled editor or something you
wrote yourself, you can connect it to your profile over the **Model Context
Protocol** (MCP). It can read your record and suggest changes, but it can't
rewrite what you wrote without your approval.

## Connecting an app

On **[Connected Apps](/data/connected-apps)**, name the key, pick the profile it
may reach, choose what the app may do and see (below), and click **Create key**.
Most clients need just two things: the server address shown on that page, and
the key as a bearer token. The page tells you when the app first connects, and
keeps showing the key in case you need to set a client up again.

For Claude Code that is one command:

```
claude mcp add --transport http smart-job-seeker \
  https://YOUR-ADDRESS/api/mcp \
  --header "Authorization: Bearer sjsmcp_your-key-here"
```

For Claude Desktop and most other clients, add a **custom connector** with the
same address and paste the key where it asks for a token.

## What it may do

- **Read only**: it sees your profile and can't change anything.
- **Ask before changing** _(recommended)_: it can propose changes, and nothing
  is written until you approve.
- **Add things directly**: it can add new entries and fill in blanks without
  asking.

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
undone. Revoke a key any time on [Connected Apps](/data/connected-apps): it
stops working at once. Each key shows which app last used it, and when.

## What it can't do

A connected app can write a **new version** of a cover letter, answer, story or
cheat sheet, or start a new empty one. Your earlier versions stay, and you pick the
one you want: what an app writes waits on the text's page until you press **Use**.
If you marked a letter or an answer final or sent, press **Mark as final** on the
new version instead. Only a letter or an answer that is still empty takes it right
away, as a draft.

An app that has to ask before changing sends the new version to Recent Changes
instead. **Apply** there makes it your text at once, and Undo puts the old one
back. On a letter or an answer you marked final or sent, it only adds the version.

An app can also record that you sent an application. A draft that an AI wrote and
you never used is not marked as sent then: the text's page asks you whether it
went out.

Running job searches, exporting PDFs, salary prep, share links, and import and
export stay yours to do in the app.
