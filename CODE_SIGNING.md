# Code Signing Policy

Free code signing provided by SignPath.io, certificate by SignPath Foundation.

tiny-viewer releases for Windows are Authenticode-signed so users can verify that binaries
were built from the public source code in this repository and have not been modified after
release.

## Signed artifacts

- `tiny-viewer.exe` (main application executable)
- `tiny-viewer-<version>-x64-setup.exe` (Windows NSIS installer)

## Team roles

| Role               | Maintainer                                 |
| ------------------ | ------------------------------------------ |
| Author / Committer | [@LiliCould](https://github.com/LiliCould) |
| Reviewer           | [@LiliCould](https://github.com/LiliCould) |
| Signing approver   | [@LiliCould](https://github.com/LiliCould) |

All signing requests are approved manually through SignPath.io before a release is published.

## Build and release process

- Source repository: <https://github.com/LiliCould/tiny-viewer>
- License: [MIT](./LICENSE)
- Builds run automatically on GitHub-hosted `windows-latest` runners via GitHub Actions
  (`.github/workflows/release.yml`) from tagged revisions of the public repository.
- Release artifacts are built from the public source, submitted to SignPath.io for signing,
  and published to GitHub Releases only from the resulting signed artifacts.

## Plugin catalog signature

Official plugin distribution uses a separate integrity mechanism in addition to Windows
Authenticode code signing:

- `plugins/index.json` is signed with an Ed25519 private key; only the corresponding public
  key is embedded in the application (`src/shared/constants/pluginPublicKey.ts`).
- The signing private key is kept in the GitHub Actions repository secret
  `PLUGIN_CATALOG_SIGNING_KEY` and is never committed to the repository. Local development can
  use an ignored key file under `.superpowers/private/`.
- Release packages (`.tvplugin`) are built from source and published as GitHub Release assets
  by `.github/workflows/plugin-release.yml` for `plugin-*-v*` tags; the catalog records their
  SHA-256 digest and size, and the app verifies the catalog signature plus the package digest
  before installing or loading a plugin.

## Privacy

See [PRIVACY.md](./PRIVACY.md).
