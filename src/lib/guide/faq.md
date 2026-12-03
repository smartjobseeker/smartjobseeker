# FAQ & troubleshooting

## Do I need to install anything?

Only to run a device of your own. If someone **shared a device with you**, you
don't install anything. See [Devices & sharing](/guide/devices).

## Windows or macOS won't open the desktop app

The app isn't code-signed yet, so both warn the first time. On Windows, click
**More info**, then **Run anyway**. On a Mac, go to **System Settings → Privacy
& Security** and click **Open Anyway**. The [Devices page](/jobs/import/devices)
shows the steps for your system.

## Why isn't my device connecting?

Check that the desktop app or container is running, that it points at the server
the Devices page names, and that the key is a **device key** (it starts with
`sjs_`). The Devices page turns green within seconds of the device coming
online.

## A search got rate-limited. Why?

Each device has a daily limit, and each person invited to it a smaller one,
so it doesn't ask a job board for more than a person would. Try again later. See
[fair-use limits](/guide/devices#fair-use-limits).

## My matches aren't great.

Usually your **profile is thin** or your **search is too broad**. See
[Getting the best results](/guide/getting-the-best-results).

## Is my data private?

Your searches run on **your** device, or one shared with you, in a browser
signed in as you. The device client is open source and its releases are signed,
so you can read exactly what runs on your hardware.

## What uses my plan?

Running a job search, matching the jobs it finds, and AI writing. Everything
else is free. When your plan runs out you can add extra usage. See
**[Usage & costs](/guide/usage)**.

## Can I delete my account?

Yes, from [Delete Account](/data/delete). Access stops at once and your data is
removed after 30 days. There's no undo, so read **[Your data](/guide/your-data)**
first.

## Can I use my own AI assistant?

Yes, anything that speaks MCP, from **[Connected Apps](/data/connected-apps)**.
See [Connecting your own AI](/guide/connected-apps).

## Can I run the whole thing myself?

Yes, the app is open source (GPLv3) and self-hosting is documented in the
[repository](https://github.com/gitaarik/smart-job-seeker). Most people only
need to run a **device**, not the whole platform.
