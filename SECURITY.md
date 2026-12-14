# Security

## Reporting a vulnerability

Write to **support@smartjobseeker.com** with "Security" in the subject. Please
do not open a public issue for it.

Say what you found, where, and how to reproduce it. A proof of concept helps
more than a scanner's report. If you would like to be credited when it is
fixed, say under which name.

You get an answer within five working days. After that you hear how it is
being handled, and again when it is fixed. Please give us 90 days before you
publish, or tell us why it should be sooner.

This address belongs to the hosted service at smartjobseeker.com. Someone
running their own instance has their own address, published at
`/.well-known/security.txt` on their site. A hole in this code affects every
instance, so report those here as well.

## In scope

- This repository: the web app, its API and its MCP server.
- The hosted service at smartjobseeker.com and its subdomains.
- The device clients, [desktop](https://github.com/smartjobseeker/desktop) and
  [browser](https://github.com/smartjobseeker/browser), and what the servers
  can make them do.

## Testing without harming anyone

- Use accounts you made yourself, or run your own instance (see the README).
  Do not read, change or delete another user's data. If you reach some by
  accident, stop, tell us, and keep no copy.
- No denial of service, no load tests, no spam, and nothing aimed at our
  staff or providers (phishing, social engineering, physical access).
- Do not run automated scanners against the hosted service.

Research done in good faith along these lines is welcome, and we will not take
action against it.

## Supported versions

Fixes go into the latest release only. The hosted service runs it, and a
self-hosted instance should update to it.
