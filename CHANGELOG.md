# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Iteration 2 shell and settings: custom-drawn Windows title bar with native frame/rounded
  corners and in-app window controls, top menu (File / Edit / View / Theme / Language / Help),
  language and theme submenus, settings menu entry at the bottom of File, and a unified settings
  dialog with Appearance, Language, Page mode & session, Plugins and Download sources pages.
- Custom CSS themes: import and manage exported `:root { --tv-* }` theme files, reject unsafe
  selectors/scripts/imports/urls, persist in `userData/themes/`, apply and remove immediately.
- Session restore (enabled by default, toggleable in Settings): restores previous windows,
  workspaces, tabs, active tab and page mode for saved files, skipping missing paths.
- Extended Markdown: task lists clickable in reading and live preview with source write-back,
  Front Matter document info property bar, footnotes, KaTeX inline/block math, safe inline HTML
  subset (disabled by default with in-app risk confirmation), and live-preview task checkboxes
  and math widgets.
- Official plugin platform: built-in plugin switches, signed (`Ed25519`) catalog verification,
  multi-proxy download fallback, SHA-256/size verification, safe zip extraction, install
  confirmation/progress dialog, enable/disable/uninstall, restricted `tv-plugin:` protocol and
  Mermaid official plugin package/build/sign/release workflow; plugin download sources settings.
- Find and replace for the current document across reading, live-preview and source modes with
  case-sensitive, whole-word and regex options, match navigation, replace current/all, invalid
  regex feedback and CM6/DOM highlighting.
- Workspace-wide search (`workspace:search`) for Markdown file names and contents with grouped
  results, previews, match options, limits, cancellation and a search palette opened by
  `Ctrl+Shift+F` or double `Shift`; clicking a result opens the file and locates the match.
- Export preview and save for HTML and A4 PDF in a unified dialog with independent theme
  selection (built-in + custom), self-contained HTML with embedded local images and strict CSP,
  hidden-window `printToPDF` generation, and localized failure handling.
- New E2E suites for document width, Markdown/plugin flows, and search/export flows; plugin
  protocol/host, workspace search, export HTML/PDF, and settings UI tests.

### Fixed

- Comfortable and wide document widths now cap relative to the main content area
  (`min(780px, 70%)` / `min(1040px, 88%)` / `100%`) so all three tiers remain distinct in the
  default compact window while preserving 780/1040/full on wide screens.
- CodeMirror line-number gutter now follows dark/custom theme tokens with a hairline separator
  and no white background; editor top padding and document width now apply in edit/source modes.
- Inline HTML risk confirmation now uses an in-app dialog consistent with the design system.
- Task checkbox source line offsets now include Front Matter line counts in reading mode.

## [0.1.0] - 2026-12-26

### Added

- Windows NSIS packaging with electron-builder: assisted installer with zh-CN/en_US
  language selection, `.md` file association (with previous-association backup/restore),
  right-click "Open with tiny-viewer" verb, desktop/start-menu shortcuts and an uninstaller
  checkbox (checked by default) to remove user data.
- Window geometry persistence per window kind (`window-state.json`) with work-area clamping
  and maximized-state restore; external-open argument parsing extracted to a tested module.
- Tag-triggered GitHub Release workflow and CI installer build validation; axe accessibility
  checks for welcome, three-state editor, outline and table editing surfaces.

- Three-state editor (reading / live-preview editing / source) built on shared CodeMirror 6
  state, with `Ctrl+1/2/3` mode commands, CommonMark + GFM table-only parsing, live-preview
  decorations, reading-mode markdown-it rendering with source-line scroll mapping, outline
  navigation, GFM table structural editing with formatting and save/recovery flush, safe
  relative Markdown links, `tv-asset:` local image loading and `https:`-only remote images.

- Initial Electron + TypeScript + React + CodeMirror 6 scaffold with electron-vite.
- Quality baseline: TypeScript strict configs, ESLint with project-local zero-hardcoding
  rules (`no-hardcoded-ui-text`, `no-raw-style-values`, `no-inline-ipc-channel`), Prettier,
  Stylelint, Vitest and Playwright configuration.
- Open-source project baseline: MIT license, README, contributing guide, changelog,
  GitHub Actions CI on Windows, Conventional Commits via commitlint and husky.
- Shared app constants and minimal smoke tests.
- Multi-window workspace and single-page single-file modes: project memory, Markdown-only
  virtualized file tree, drag-and-drop folder opening, workspace switching, tab bar and
  unified open prompt with unsaved-change guard.
- CodeMirror 6 source editor with encoding/BOM/EOL-preserving saves, atomic writes,
  external-change reload/conflict handling, missing-file recreate/save-as/cancel flow and
  duplicate-open protection.
- Crash recovery drafts stored under isolated `userData/recovery`: four disk baseline states,
  restore dialog, single-page one-at-a-time restore, draft cleanup on save and confirmed discard.
- Localization platform with `zh-CN` as default, fallback and base locale plus complete
  `en-US`, typed preload bridge, secure Electron window defaults, native localized menu and
  app settings (language and page mode).
- Playwright Electron end-to-end suite covering workspace/documents, open flows, save safety,
  recovery and single-page flows, with isolated temporary user data and `yarn verify` gate.
- Light, dark and system-following appearance themes built on shared `--tv-*` design tokens,
  with the choice persisted in app settings.
- Export the current resolved theme token set as a standalone CSS file from the settings dialog,
  including cancel handling and localized write-failure feedback.
- Refined application layout: collapsible project switcher with project paths in the workspace
  sidebar, active-file highlighting in the file tree, tab bar with an inline three-state mode
  control, document header and status bar for single-file windows, and updated welcome page
  actions.
- Custom pine-sprig application icon with SVG masters, transparent PNG previews, multi-size
  Windows ICO assets, a dark variant and runtime window icon integration.
- Adjustable document column width in settings (Comfortable / Wide default / Full) shared by
  source editor, document styles and the inline conflict notice.
- In-app About dialog with version, clickable README and GitHub repository links, plus a
  top-level Theme menu for switching Follow system / Light / Dark directly from the menu bar.
- End-to-end coverage for theme switching, system theme following, theme CSS export and
  conflict prompt layout.

### Fixed

- Main windows now appear after their first frame is ready (`ready-to-show`/`did-finish-load`)
  instead of staying hidden forever with `show: false`.
- Recent projects on the welcome page are now clickable rows that open or focus the workspace
  through the same switching and unsaved-change guard flow as the sidebar.
- Tab strips hide their horizontal scrollbar while keeping the active tab scrolled into view,
  and the settings close button stays pinned to a fixed header without overlapping scrolling
  fields.
- Help menu About/Repository actions now open the README/repository in the default browser
  through an allowlisted main-process external-link bridge.
- The main process now syncs the persisted theme setting with Electron's native theme source
  so native window chrome and menus follow light, dark and system themes; the application icon
  now appears in window chrome.
- External-change conflict prompts now render as an inline notice aligned with the document
  column, keeping clear spacing below the tab bar and staying within narrow windows.

### Changed

- `TINY_VIEWER_USER_DATA_DIR` is only honored in unpackaged development/test runs and is
  ignored by packaged builds.
- Dialogs, recovery lists, error views and editor typography now share the unified design
  tokens, including dark theme contrast across all surfaces.
- Application chrome now reads as a single paper surface: sidebar, tab bar, document header and
  status bar share the canvas background without full-width divider lines, the three-state mode
  control is borderless, and welcome project rows are flat list entries.
- Buttons now use compact 32px/28px heights, 8px corner radii and quieter ghost styling for
  secondary actions; scrollbars outside the tab strip use a thin rounded token-based style.
- The three-state mode switch is now a compact icon-only segmented control in the top bar with
  accessible labels and tooltips.

[Unreleased]: https://github.com/LiliCould/tiny-viewer/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/LiliCould/tiny-viewer/releases/tag/v0.1.0
