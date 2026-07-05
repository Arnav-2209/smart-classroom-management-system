# Contributing

Thanks for considering a contribution to Smart Classroom Command Center.

## Setup

```bash
git clone https://github.com/<your-username>/smart-classroom-management-system.git
cd smart-classroom-management-system
npm install
npm run serve   # serves web/ at http://localhost:8000
```

Firmware changes require the Arduino IDE or PlatformIO with ESP32 board support — see [Firmware Setup](README.md#firmware-setup) in the README.

## Workflow

1. Fork the repo and create a branch: `git checkout -b feature/short-description`
2. Make your changes. Keep `src/app.ts` (typed analytics) and `web/app.js` (deployed dashboard logic) in sync if you change scoring/derivation logic.
3. Run `npm run typecheck` before opening a PR.
4. Commit with a clear, descriptive message (imperative mood, e.g. `Add exponential backoff to ThingSpeak polling`).
5. Open a pull request describing what changed and why.

## Code Style

- TypeScript: strict mode is on (`tsconfig.json`) — keep types precise, avoid `any` where possible.
- Keep firmware pin/constant definitions in the header block at the top of `SmartClassroom.ino`.
- Never commit `web/firebase-config.js` or `firmware/secrets.h` — both are gitignored on purpose.

## Reporting Issues

Open a GitHub issue with steps to reproduce, expected vs. actual behavior, and (for firmware issues) your board/library versions.
