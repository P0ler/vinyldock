# Instructions for AI coding agents

Read [CONTEXT.md](CONTEXT.md) and [PLAN.md](PLAN.md) before changing anything.

## Git

- Commit directly to `main`. Do not create branches.
- Commit about every 400 lines of code. Keep each commit to one topic.
- Push after every 5 commits.
- Do not add attribution lines to commit messages or pull request descriptions.
- Never commit secrets or build output. The one exception is the released `dist/vinyldock.exe`, which has the Google desktop client built in; update it only for a release.

## Code

- Rust for Windows APIs and audio processing; the front end only draws and sends commands.
- Put build output outside the OneDrive folder.
- Run what you changed before saying it works.

## Documents

- Tick stages in PLAN.md as they are finished.
- Update "Current state" in CONTEXT.md and the diagrams in FLOW.md when the design changes.
- Keep README.md accurate about what is built and what is only planned.
