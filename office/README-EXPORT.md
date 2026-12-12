# AI Command Office v72
Source snapshot from the published v72 commit: e0a863dced1e145745763a212c78513fb1eb1d03.

- `worker/`: web UI, worker source and build script
- `dist/`: published build artifacts
- `drizzle/`: database schema and migrations, not a data dump
- `tests/`: local regression tests
- `Claude-Code-Office-Handoff.md` and `Codex-Office-Handoff.md`: continuation notes

Open this folder in Codex or Claude Code. To rebuild, run `node worker/build.mjs`
from the extracted folder. Run the Node scripts in `tests/` for regression checks.
This is the Office web project, not a standalone Windows installer. A deployed
copy needs its own hosting bindings and credentials. The Windows local engine,
private GitHub clipping runner, live database records, keys and rendered videos
are not included.
