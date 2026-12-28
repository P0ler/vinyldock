# Contributing

Thank you for helping. Bug reports, hand-testing and code are all welcome. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

Ideas for a first contribution are listed under [Contributors wanted](README.md#contributors-wanted).

## Ways to help

- **Report a bug** or **a hand test** with the [issue forms](https://github.com/P0ler/vinyldock/issues/new/choose). Many features have never been tried by hand.
- **Suggest a feature.** For anything large, open an issue before writing code.
- **Report a security problem** privately, as described in [SECURITY.md](SECURITY.md), not in an issue.

## Setup

Install the tools listed under [Run from source](README.md#run-from-source), fork the repository, then:

```powershell
git clone https://github.com/<your-name>/vinyldock.git
cd vinyldock
.\scripts\dev.ps1         # run the app
.\scripts\dev.ps1 test    # run the tests
```

If the repository is inside OneDrive or another synced folder, keep build output outside it. The scripts already do this.

## Making a change

1. Check [PLAN.md](PLAN.md) for the current stage and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for where things live.
2. Outside contributors work in a fork. Maintainers commit to `main`.
3. Keep commits small: one topic, about 400 lines of code at most.
4. Run the app and the tests, and check your change.
5. Open a pull request that says what changed and how you tested it.

## Code

- Rust handles Windows APIs, network requests and audio processing. The front end only draws and sends commands.
- The audio callbacks must not allocate or wait for a lock.

## Documents

- Keep [README.md](README.md) accurate about what is built, what is untested and what is only planned.
- Update [CONTEXT.md](CONTEXT.md), [FLOW.md](FLOW.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) when the design changes.
- Tick stages in [PLAN.md](PLAN.md) as they are finished.

## Rules

- Use only artwork, sounds and code you made or that are licensed for reuse, and record the license.
- Do not copy assets, text or code from Repi or any other app.
- Say so in the README if a change sends data off the device.
- Never commit secrets or build output. The one exception is the released `dist/vinyldock.exe`, which has the Google desktop client built in.
