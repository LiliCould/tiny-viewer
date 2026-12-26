# Privacy Policy

tiny-viewer is a local-first desktop application. It does not create user accounts, collect
telemetry or analytics, upload documents, or send usage data to the project maintainers.

## Data stored locally

tiny-viewer stores application data only on the user's computer, under the default Electron
user-data directory `%APPDATA%\tiny-viewer` (for example `settings.json`, `projects.json`,
`window-state.json`, and crash recovery drafts). This data is not transmitted anywhere.

Users can remove this data by checking the default-checked "Also delete user data" option in
the Windows uninstaller, or by deleting the user-data directory manually.

## Network access

The application does not phone home, check for updates, or send documents or settings to the
project maintainers.

If a Markdown document references a remote image with an `https://` URL, the application loads
that image from the referenced host when the document is displayed. Those third-party hosts
may receive standard HTTP request information (such as the user's IP address and user agent).
Local images are read directly from disk. No document content is sent to the project
maintainers.

## Third-party services

The application itself does not integrate third-party analytics, advertising, or tracking
services.

## Contact

For privacy questions or reports, please open an issue at
<https://github.com/LiliCould/tiny-viewer/issues>.
