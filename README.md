# Dynamic Widget

An Obsidian sidebar widget that changes with the note you are in — plus a set of
PARA-oriented views for navigating a second brain.

## Views

| View | Command | What it shows |
|---|---|---|
| Dynamic Widget | `Open Dynamic Widget` | Context for the active note: calendar, cover art, related notes, and a footer of resolved links. |
| Areas | `Open Areas` | Your Areas hierarchy, styled from folder emoji, with inline header tags. |
| Someday Maybe | `Open Someday Maybe` | The someday/maybe backlog, sorted by modified time. |
| Vault Breakdown | `Open Vault Breakdown` | A live pie chart and table of every note by top-level folder. |
| Private Note | `Toggle Private Mode` | A dedicated leaf for notes you don't want on screen by default. |

The widget follows the active file — if a note is moved or renamed, the sidebar
updates in place rather than going stale.

Related **Relationships** notes render as a grid of cards rather than a list: a
circle-masked cover photo (from the note's `cover` frontmatter) with the name
below, and the note's `icon` as a badge on the corner of the photo. Cards are
ordered most-recently-modified first, and the number per row follows the width
of the sidebar.

## Calendar and Reminders (optional, macOS only)

Events and reminders come from two command-line tools that read Apple Calendar and
Apple Reminders through EventKit. Both need Go:

```bash
go install github.com/BRO3886/ical/cmd/ical@latest   # Calendar events
go install github.com/BRO3886/rem/cmd/rem@latest     # Reminders
```

The first time the plugin calls them, macOS asks whether Obsidian may access Calendar
and Reminders. If you denied it, turn it back on under System Settings → Privacy &
Security. Obsidian doesn't see your shell's `PATH` when it's launched from the Dock, so
the plugin looks for the binaries in `~/go/bin`, `/opt/homebrew/bin` and
`/usr/local/bin`, in that order.

Both are optional. Without them, or on Windows, Linux or mobile, the plugin loads
normally and those sections fall back or step aside:

| Where | Without `ical` | Without `rem` |
|---|---|---|
| Sidebar on a day note | Events lists that day's notes from your Events folder, or is hidden | Reminders is hidden |
| Home | Today lists today's event notes, or "No events today." | "Reminders unavailable." |
| Calendar view | "Calendar events need the ical CLI on macOS desktop." | — |

## Calendars and areas

Clicking an event in the widget's **Events** section creates a note for it. To have
that note filed automatically, tell an Area which calendars belong to it with a
`calendars` frontmatter key:

```yaml
# Areas/Family.md
---
type: area
calendars:
  - Josh/Diane
  - Personal
---
```

An event on the `Josh/Diane` calendar then gets `areas: - "[[Family]]"` on creation.
Names are matched case-insensitively, more than one Area may claim the same calendar,
and events on unmapped calendars are created with `areas: []` as before.

## Installation

Not in the community plugin list. Install from a release:

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](../../releases/latest).
2. Drop them in `<your-vault>/.obsidian/plugins/obsidian-dynamic-widget/`.
3. Enable **Dynamic Widget** in Settings → Community Plugins.

Or point [BRAT](https://github.com/TfTHacker/obsidian42-brat) at this repo.

## Development

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for the vault symlink + hot-reload dev loop,
and [`AGENTS.md`](./AGENTS.md) for build and release conventions.

## History

Extracted from the `joshmedeski/obsidian-dynamic` monorepo. The commits before the
extraction commit are the original 2025 esbuild-based version of this plugin; the
current tree is the newer Vite version that was developed in the monorepo.
