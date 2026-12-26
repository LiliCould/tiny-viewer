# Privacy Policy

tiny-viewer is a local-first desktop application. It does not create user accounts, collect
telemetry or analytics, upload documents, or send usage data to the project maintainers.

## Data stored locally

tiny-viewer stores application data only on the user's computer, under the default Electron
user-data directory `%APPDATA%\tiny-viewer` (for example `settings.json`, `projects.json`,
`window-state.json`, `session.json`, `plugins-state.json`, custom themes under `themes/`,
installed plugins under `plugins/`, and crash recovery drafts). This data is not transmitted
anywhere.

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

## Plugin downloads

The application only accesses the network for plugins when the user chooses to install or
update an official plugin (for example Mermaid):

- The official plugin catalog (`plugins/index.json`), its signature, and the `.tvplugin` package
  are downloaded from GitHub or from a third-party acceleration proxy selected by the user.
  When a proxy fails, the app tries the other configured presets and finally direct GitHub.
- Third-party proxies are independent forwarding services and may see standard HTTP request
  metadata such as the user's IP address and user agent. The app warns before using a proxy.
  No documents or settings are uploaded; the plugin index signature (Ed25519) and package
  SHA-256 verification ensure a proxy cannot alter plugin content.
- Installed plugins are stored locally under the app's user-data directory and can be removed
  by uninstalling them or deleting the user-data directory.

## Third-party services

The application itself does not integrate third-party analytics, advertising, or tracking
services. When a user chooses a plugin download proxy, that proxy operator is a third-party
service acting only as a transfer channel.

## Contact

For privacy questions or reports, please open an issue at
<https://github.com/LiliCould/tiny-viewer/issues>.
