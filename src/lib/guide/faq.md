# FAQ & troubleshooting

## Do I need to install anything?

Only to run a device of your own. If someone **shared a device with you**, you
don't install anything. See [Devices & sharing](/guide/devices).

## Windows or macOS won't open the desktop app

The app isn't code-signed yet, so both warn the first time. On Windows, click
**More info**, then **Run anyway**. On a Mac, go to **System Settings → Privacy
& Security** and click **Open Anyway**. The [My Devices page](/jobs/import/devices)
shows the steps for your system.

## Why isn't my device connecting?

Check that the desktop app or container is running, and that it points at the
server the My Devices page names. In the desktop app, click **Sign in**, then
**Allow** on the page that opens in your browser. For a container, check that the
key is a **device key** (it starts with `sjs_`). The My Devices page turns green
within seconds of the device coming online.

## A search got rate-limited. Why?

A device needs a few minutes between runs and has a daily limit, and each person
invited to it a smaller one, so it doesn't ask a job board for more than a
person would. Try again later. See [fair-use
limits](/guide/devices#fair-use-limits).

## My matches aren't great.

Usually your **profile is thin** or your **search is too broad**. See
[Getting the best results](/guide/getting-the-best-results).

## Is my data private?

Job boards you sign in to are searched on **your** device, or one shared with
you, in a browser signed in as you. Career sites and remote job boards are
searched from our server. You sign in to job boards yourself in that browser,
and Smart Job Seeker never holds your passwords for them.

Your profile, your applications and the postings your searches import are kept
on the server you signed in to. Other people see a CV of yours only when you
make it public or make a link for it: see
[Sharing your CV](/guide/sharing-your-cv). The AI features send the text they
work on, such as a posting and the parts of your profile the task needs, to the
AI provider that server uses. You can export everything or delete your account:
see **[Your data](/guide/your-data)**.

The device client is open source, so you can read what runs on your hardware,
and it checks every update against a signature before installing it. That is
not the certificate Windows and macOS look for, which the installers don't have
yet, so both still warn on first launch.

## What uses my plan?

Running a job search, matching the jobs it finds, what AI reads or writes for
you, and PDF exports. Everything else is free. When your plan runs out you can
add extra usage. See **[Usage & costs](/guide/usage)**.

## I changed something in my profile by accident

Click **Undo** if you're still on the page. Otherwise the clock above the field
has its older versions: see **[Your data](/guide/your-data)**.

## Can I delete my account?

Yes, from [Delete Account](/data/delete). Access stops at once and your data is
removed after 30 days. You can't undo it yourself, so read **[Your
data](/guide/your-data)** first.

## Can I use my own AI assistant?

Yes, anything that speaks MCP, from **[Connected Apps](/data/connected-apps)**.
See [Connecting your own AI](/guide/connected-apps).

## Can I run the whole thing myself?

Yes, the app is open source (AGPLv3) and self-hosting is documented in the
[repository](https://github.com/smartjobseeker/smartjobseeker). Most people only
need to run a **device**.

## My question isn't here.

Ask the [assistant](/guide/assistant), or write to us with **Send Feedback** in
the sidebar. See [Getting help](/guide/getting-help).
