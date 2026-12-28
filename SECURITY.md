# Security

## Reporting a vulnerability

Please do not describe a security problem in a public issue, pull request or discussion.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. If that button is not there, open an issue that only asks a maintainer for a private way to report, with no details.

Say what the problem is, how to reproduce it, which version you used and what someone could do with it. Never include your own tokens, passwords or client files.

## Supported versions

Fixes go to `main` and the next release. Older releases are not updated.

## Worth knowing

- The released executable is not code-signed. Download it only from this repository's releases page.
- A Google desktop OAuth client is built into the released executable and can be extracted from it. Sign-in uses PKCE.
- Sign-ins are encrypted with Windows data protection for your user account. Other programs running as you can still decrypt them.
- The Spotify sign-in and YouTube Music access use unofficial interfaces.
