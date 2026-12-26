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

## Privacy

See [PRIVACY.md](./PRIVACY.md).
