# Devices & sharing

SJS imports jobs in a **real browser on a device**, signed in as you. That can be
a device of your own, or one a friend shares with you.

## Using a device shared with you

If a friend sent you an invite link, **there's nothing to set up**: their device
is shared with you. Create an Import Task and run it. It works while their
device is online, and the [Devices](/jobs/import/devices) page shows whether it
is.

## Running your own device

- **Desktop app**: the quickest way, importing while your computer is on.
- **Docker on a NAS or home server**: always on, and the right choice if you
  want to **share with others**.

Go to **[Job Import → Devices](/jobs/import/devices)**, click **New Key**, and
the wizard walks you through it. When a connected app sets up a device for you, it
waits on that page, and does nothing until you press **Confirm this device**. You get
a mail when one is waiting. The full host setup is in the
[Power User Guide](https://github.com/smartjobseeker/smartjobseeker/blob/main/docs/POWER_USER_GUIDE.md)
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
the browser back at any time: choose **Open Browser** on an import of yours, then
**Take over**. That closes it for the other person, or stops their import if one
is running, and they're told you did. When you stop sharing the device with
someone, an import of theirs that is running on it stops too.

They can't open your router or other machines in your home, or each other's
files. That needs a recent image: until you update it, only you can open the
browser, and the Devices page says so. They do use your internet connection, so
share with people you trust.

The **desktop app** can't keep people apart like that, so only you can see its
browser. People you share it with can still import on it. When a site asks them
to sign in or to prove they're human, you have to do that for them on your
computer, so for sharing, Docker on a NAS or home server works better.

## Fair-use limits

So that a device doesn't ask a job board for more than a person reasonably
would, it has a daily limit, and each person you've invited a smaller one.
Hosting a handful of people fits comfortably within them.
