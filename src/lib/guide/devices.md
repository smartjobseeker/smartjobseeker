# Devices & sharing

SJS imports jobs in a **real browser on a device**, signed in as you. That can be
a device of your own, or one a friend shares with you.

## Using a device shared with you

If a friend sent you an invite link, **there's nothing to set up**: their device
is shared with you. Create an Import Task, choose their device on its page, and
run it. A shared device only ever runs the tasks you choose it for, since the
sites see you sign in from there. It works while their
device is online, and the [My Devices](/jobs/import/devices) page shows whether it
is.

## Running your own device

- **Desktop app**: the quickest way, importing while your computer is on.
- **Docker on a NAS or home server**: always on, and the right choice if you
  want to **share with others**.

The steps for both are on **[Job Import → My Devices](/jobs/import/devices)**.
In the desktop app you click **Sign in**, then **Allow** on the page that opens
in your browser. For Docker you click **New Key**, and the page gives you the
text to paste, with the key filled in. When a connected app sets up a device for
you, it waits on that page, and does nothing until you press **Confirm this
device**. You get a mail when one is waiting. The full host setup is in the
[Power User
Guide](https://github.com/smartjobseeker/smartjobseeker/blob/main/docs/POWER_USER_GUIDE.md)
on GitHub.

## Sharing your device with others

From the **⋮** menu on your device, send someone you trust a single-use invite
link. They can run their searches through your device with nothing to set up,
and you can revoke that any time. Anyone who accepts your invite becomes one of
your **[Contacts](/contacts)**, so next time you can share another device with
them straight from the list, without a link.

Your accounts stay yours. A device keeps a separate browser profile for each
person, and shows the browser to one person at a time: you see it while your own
import runs or when you open it yourself, and so do they. While someone else has
it open, your import waits until they're done. It's your device, so you can take
the browser back at any time: in the **Settings** of an import of yours, under
**Browser**, choose **Open its browser**, then **Take over**. That closes it for
the other person, or stops their import if one is running, and they're told you
did. When you stop sharing the device with someone, an import of theirs that is
running on it stops too.

While you have the browser open yourself, your own imports wait as well: until
you say you're signed in, a minute after you close it, or five minutes after you
last used it. An import you
start by hand in that time doesn't wait. If another import of yours is already
running when you open the browser, you can stop it there or wait until it's done.

They can't open your router or other machines in your home, or each other's
files. That needs a recent image: until you update it, only your own imports run
on the device, and the My Devices page says so. They do use your internet connection, so
share with people you trust.

The **desktop app** can't keep people apart like that, so it runs only your own
imports. To share, run a device with Docker on a NAS or home server.

## Fair-use limits

So that a device doesn't ask a job board for more than a person reasonably
would, it takes a few minutes between runs and has a daily limit, and each
person you've invited a smaller one. Hosting a handful of people fits
comfortably within them.
