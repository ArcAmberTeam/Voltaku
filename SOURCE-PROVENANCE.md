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

Open development pull requests against `develop` for staging. Other contributors need one approving repository administrator. Repository administrators may merge through a pull request without an additional review. Keep the owners on `develop` aligned with the repository administrator list when access changes. The `main` ruleset governs releases separately.
