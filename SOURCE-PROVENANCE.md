# Source provenance

This initial source snapshot was prepared from `D:\cncf` on 2026-12-10.

- NodeBB upstream: https://github.com/NodeBB/NodeBB
- Upstream release: v4.16.8
- Upstream commit: f7ee36d64fee09a39229836dbabad79044f18172
- `forum/` contains the available tracked upstream source, local dependency manifests and the local setup helpers. Upstream Git history is not imported; upstream licensing is retained in `forum/LICENSE`.
- Custom project source is in `plugins/nodebb-plugin-maker-resources/`, `scripts/` and `tests/integration/`.
- The local `forum/package.json`, `forum/package-lock.json`, `scripts/database/package.json` and `scripts/database/package-lock.json` (originally under `runtime/`) are included to preserve the installed project's dependency definitions.
- Databases, credentials, uploaded content, generated previews, logs, caches, installed dependencies and backups are excluded. Local configuration and database initialization are required before running a fresh clone.

## Development

Push development commits to `rioco`, then open a pull request targeting `main`.
Required code-owner reviewers: `16602499284-dot`, `IwakuraRin`, `Metalxiaoxiao` (one approval).
Repository administrators may bypass review requirements only through a pull request, once the corresponding GitHub ruleset is enabled.
