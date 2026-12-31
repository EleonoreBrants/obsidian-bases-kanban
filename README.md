# Kanban Bases View Plugin for Obsidian

A kanban-style drag-and-drop custom view for Obsidian Bases that allows you to organize your notes into columns based on any property.

## Demo

<video src="https://github.com/user-attachments/assets/fa75825a-3e8e-4b92-97b9-0216cabde08d" controls width="100%" title="Kanban Bases View Demo - Drag and drop with color themes"></video>

## Features

- **Dynamic Column Generation**: Select any property from your base to generate kanban columns automatically
- **Drag and Drop**: Move cards between columns with smooth animations
- **Quick Add Buttons**: Create new cards directly from a column's `+` button with the column value, and swimlane value when used, filled in automatically
- **Column Reordering**: Drag columns by their handle (⋮⋮) to reorder them to your preference
- **Swimlanes**: Optionally group the board into horizontal lanes using a second property
- **Column Color Themes**: Assign colors to columns using the color picker button for visual categorization
- **Column Order Persistence**: Your column order is saved per property and persists across sessions
- **Property Selection**: Choose which property determines your columns (e.g., "Status", "Priority", "Category")
- **Uncategorized Entries**: Notes without a value for the selected property are automatically grouped in an "Uncategorized" column
- **Property Display**: Selected properties are shown on each card for at-a-glance context
- **Custom Card Titles**: Display a frontmatter property as the card title instead of the file name — useful when files share a common name (e.g., `README.md`) across folders
- **Cover Images**: Show a cover image on each card by picking a frontmatter property — mirrors Obsidian's native Cards view *Image property* with matching fit (cover/contain) and aspect-ratio controls, so one frontmatter field works for both views
- **Property Word Wrap**: Toggle property text wrapping on cards to handle long property values
- **Empty swimlanes**: Saved swimlanes remain visible when their last card leaves, so you can drag cards back into them. Turn off **Show empty swimlanes** to hide them without discarding their saved order. The synthetic **Uncategorized** lane is only shown while it has matching cards.
- **Collapsible columns**: Select the arrow in a column header to collapse it into a narrow pill. Matching columns collapse together across swimlanes; state is saved per view and grouping property. Expand the column to show its cards and drop targets again.
- **Click to Open**: Click any card to open the corresponding note (Cmd/Ctrl+click to open in new tab)
- **Visual Feedback**: Clear visual indicators during drag operations
- **Responsive Design**: Works well on different screen sizes

## Installation

### Manual Installation

1. Download the latest release from the [Releases](../../releases) page
2. Extract the plugin folder to your vault's `.obsidian/plugins/` directory
3. Reload Obsidian
4. Enable the plugin in Settings → Community plugins

### Development Installation

1. Clone this repository:
   ```bash
   git clone https://github.com/xiwcx/obsidian-bases-kanban-custom-view.git
   cd obsidian-bases-kanban-custom-view
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Build the plugin:
   ```bash
   npm run build
   ```

4. Link or copy the plugin folder to your vault's `.obsidian/plugins/` directory

## Usage

1. Create or open a Base in Obsidian
2. Add a view and select "Kanban" as the view type
3. Select the property you want to use for columns (e.g., "Status") in the "Group by" option
4. Your notes will be automatically organized into columns based on the selected property's values
5. Drag cards between columns to update the property value
6. Optionally, set "Add card to column folder" to a folder path — this enables a `+` button in each column header for quickly creating cards with that column's value pre-filled
7. Click any card to open the corresponding note (Cmd/Ctrl+click to open in new tab)
8. Drag columns by their handle (⋮⋮) to reorder them - your preferred order will be saved
9. Optionally, select a property in "Swimlane by" to split the board into horizontal lanes
10. Optionally, select a property in "Card title property" to display that property's value as each card's title instead of the file name

### Sorting

Use the Base toolbar's **Sort** menu to order cards by properties. Sorting applies
within each column, or within each column/swimlane cell when swimlanes are enabled.
Column and swimlane order are configured separately in the view options:

- **Column sort** and **Swimlane sort** each offer **Manual** (the default),
  **Ascending**, and **Descending**.
- Automatic axis sorting orders group values, including empty saved columns.
  ISO dates sort chronologically, numeric values sort numerically, and
  **Uncategorized** stays last in either direction.
- Drag handles are disabled for an automatically sorted axis. Switch that axis
  back to **Manual** to restore its saved order and enable dragging again.

When **Card order** is unset, an active Base sort takes precedence over saved
manual card ordering. You can still move cards between columns and swimlanes.
The Base sort determines where they appear. Clear all sort rules to manually
reorder cards again. Saved manual ordering is retained while sorting is active.

Select a note property under **Card order** to save dragged positions in the
notes. Choose a property separate from **Group by** and **Swimlane by**. The view
sorts numeric positions in ascending order, followed by unnumbered cards. Cards
with the same position keep their Base query order. Dragging assigns consecutive
positions starting at 1 to visible cards in each affected column or swimlane
cell. Other views can sort by the same property with matching filters and grouping.

### Color banner

Add one entry per rule in the **Color rules** view option, using the format
`Property operator value -> color`. The first matching rule colors a strip across
the top of the card; cards matching no rule are unchanged. Adjust the strip with
**Color banner height (px)** or the `--obk-banner-height` CSS variable.

```
Projet = Alpha -> green
Statut != Done -> #ff8800
Échéance < 2026-12-01 -> var(--color-red)
Notes empty -> gray
Échéance !empty -> blue
```

- Operators: `=`, `!=`, `>`, `<`, `>=`, `<=`, `contains`, `empty`, `!empty`.
- Comparisons ignore case. `=` also matches any item of a list, and a link such as
  `[[Folder/Alpha|Shown]]` matches its note name or alias.
- A bare property name means `note.<name>`; `file.` and `formula.` prefixes are accepted.
- Colors: CSS names, hex, `rgb()`/`hsl()` or `var(--…)`. Invalid rules are ignored
  and listed in the developer console.

### Sub-pages

Select a link property (for example **Parent**, holding `[[Parent page]]`) in
**Sub-page parent property** to nest child pages under their parent. Leave it empty
to turn the feature off.

- A child sits directly under its parent, indented (**Sub-page indent (px)** or the
  `--obk-subpage-indent` CSS variable), up to four levels deep. Nesting only applies
  between cards in the same column and swimlane. Children whose parent is elsewhere are
  gathered, indented, under a thin greyed **↳ Parent** header (not a card, it cannot be
  dragged) that opens the parent. When that parent is itself a child of another header in
  the column, its header is nested under that one.
- A card with sub-pages has a fold button: select it to hide or show them, and the count
  of hidden sub-pages is shown while folded. A group header folds its children the same
  way. The state is saved in the view. Turn it off with **Fold sub-pages under their parent**.
- Siblings keep their manual order or follow the Base sort.
- Dragging a parent moves only that card; its children stay where they are, so a parent
  and its children can sit in different columns. A child dragged inside its column
  reorders among its siblings, and one dropped elsewhere in the column snaps back
  under its parent. A card's parent link is never rewritten by a drag.
- Hover a card (always visible on touch devices) and select **+** to add a sub-page.
  It is created in the **Add card to column folder** folder, or next to the parent when
  that is not set, with the parent link and the parent's column and swimlane. Other
  properties of the parent are copied according to **Copy from parent**
  (see [New card properties](#new-card-properties)).

### Automatic status

Turn on **Automatic status** to let the plugin write the status of some cards for you.
The status is the view's **Group by** property and must be a note property. Set the
five terms in **To do status**, **In progress status**, **Waiting status** and
**Done status** and **Discarded status** to match your column names; comparisons ignore case.

**Parents follow their sub-pages.** A card with sub-pages (see [Sub-pages](#sub-pages))
takes its status from its direct children, evaluated from the deepest level upward:

1. All children to do → to do.
2. All children discarded → discarded.
3. All children done or discarded, at least one done → done.
4. Only waiting, done or discarded children, at least one waiting → waiting.
5. Anything else, including an unknown or empty status → in progress.

**Dependencies.** Select a link property in **Dependency property**, holding one or
several links such as `[[Other page]]`. The card is set to waiting while any linked
page is neither done nor discarded, and goes back to the to-do status once every linked
page is one or the other. Once that happens, the dependency property is removed from the note, so
the page can then be moved freely (a page that was not waiting keeps its status and
loses the property too). Turn this off with **Clear dependency link when unblocked**; the
property is kept when one of its links does not resolve to a note. Links that do not
resolve to a note are ignored. A card that is both blocked and a
parent stays waiting until it is unblocked, then follows its children again.

**Manual override.** Dragging a card that has sub-pages or waits for a page to another
column stops the automatic rules for that card. The plugin records this in the
**Override property** (`kanban-override` by default) in the note, and the card shows a
reset button. Select it to apply the automatic status again, or select **Reset
automatic status** above the board to clear every override in the view after a second
selection to confirm. An overridden card keeps its status and counts with it for its own
parent.

Notes:

- The plugin writes to your notes' properties, and only when the computed status differs
  from the current one.
- Statuses are updated while the view is open. A status that changed while it was
  closed is corrected the next time you open it.
- Only cards shown in the view are rewritten. Sub-pages hidden by the view's filters (for
  example done pages) still count towards their parent: they are read from the notes'
  properties and are never modified. A link must be a wiki link for a hidden sub-page to
  be found. A linked page filtered out of the view is read from its properties too.

### New card properties

These options apply to cards created with a column's **+** button and to sub-pages
created with a card's **+** button. The native **New** button of the Bases toolbar is
handled by Bases itself and ignores them.

- **Default properties**: one `Property = value` entry per line, for example
  `Project = [[p1]]` or `Status = Todo`. `true`/`false` become booleans, numbers become
  numbers, `a, b` becomes a list and anything else is text (wikilinks included). A default
  only applies when the property is missing or empty on the new card, so the column,
  swimlane, parent link, copied parent values and Base filter values always win. Options
  are per view, so two views of the same Base can use different defaults.
- **Copy from parent** (sub-pages): **Only listed properties** (default) copies just the
  properties named in **Copy from parent properties**; **All except listed properties**
  copies every other property of the parent. Empty values are never copied, and the parent
  link, column and swimlane properties keep their own rules. Values are copied once, when
  the sub-page is created.
- **Filters with `or`**: Bases fills a new card with the values of every `==` condition in
  the view's filters, even those inside an `or`, which the card does not need to match.
  The plugin keeps only the values required by `and` conditions and removes the others
  (for example `type = project` in `or: [type == "project", status != "Done"]`).
  Properties displayed by the view keep their empty placeholder. If the filters cannot be
  analysed (Base embedded in a note, unknown syntax), nothing is removed.

### Example

If your base has a "Status" property with values "To Do", "Doing", and "Done":
- Select "Status" in the "Group by" dropdown
- Three columns will appear: "To Do", "Doing", and "Done" (plus an "Uncategorized" column for notes without a status)
- Drag cards between columns to change their status
- If "Add card to column folder" is configured, click the `+` button to create a new note with that status in that folder
- Click any card to open the note (Cmd/Ctrl+click to open in new tab)
- Drag columns by their handle to reorder them - your order preference will be remembered

If your base also has a "Priority" property with values "High", "Medium", and "Low":
- Select "Status" in the "Group by" dropdown
- Select "Priority" in the "Swimlane by" dropdown
- The board will render one horizontal lane for each priority, and each lane will contain the same status columns
- Drag cards sideways to change their status, or drag them to another lane to change their priority
- Click a `+` button inside a lane to create a new note with both its status and priority filled in
- Drag lane headers to reorder lanes, use the lane toggle to collapse or expand a lane, and drag any column header to reorder that column across all lanes
- Notes without a value for the swimlane property appear in an "Uncategorized" lane
- Leave "Swimlane by" unset to use the original single-axis kanban layout

If your project folders each contain a `README.md` with a `title` property:
- Select `title` in the "Card title property" dropdown
- Cards will display the `title` property value instead of "README"
- If a note is missing the property, the file name is used as a fallback

If your notes have a frontmatter property pointing at a cover image (e.g., `cover: "[[book-cover.jpg]]"` or `cover: "https://example.com/poster.jpg"`):
- Select that property in the "Image property" dropdown
- Each card gets a cover image above the title
- Use "Image fit" to choose between Cover (crop to fill) and Contain (letterbox)
- Drag the "Image aspect ratio" slider to size the cover — wide banner on the left, tall portrait on the right
- The same property value also works in Obsidian's built-in Cards view, so the two views stay in sync

## Development

### Prerequisites

- Node.js (v24)
- npm

### Building

```bash
npm run build
```

### Development Mode

```bash
npm run dev
```

This will watch for changes and rebuild automatically.

### Testing

```bash
npm test
```

For isolated testing in **real Obsidian**, run `npm run test:e2e`.
The harness uses only an invented polygon-laboratory fixture, never your personal vault.
See [E2E testing](docs/e2e-testing.md) for local debugging, CI, and failure diagnostics.

### Type Checking

```bash
npm run typecheck
```

### Linting and Formatting

This project uses [ESLint](https://eslint.org/) for linting and [Biome](https://biomejs.dev/) for formatting. They are intentionally kept separate.

**Lint** (reports rule violations):
```bash
npm run lint
```

**Lint with auto-fix**:
```bash
npm run lint:fix
```

**Format** (rewrites files):
```bash
npm run format
```

**Check formatting** (exits non-zero if unformatted; used by CI and the pre-commit hook):
```bash
npm run format:check
```

### Technical notes

- The plugin uses the **`.obk-`** CSS class prefix (Obsidian Bases Kanban) for all view UI classes to avoid collisions with other plugins and themes.

## Releasing

### Changesets

Every ordinary PR must add a [changeset](https://github.com/changesets/changesets):

```bash
npm run changeset
```

Select **patch** for fixes, **minor** for features, or **major** for breaking changes. A major bump from `0.x` produces `1.0.0`. Describe the user-facing change; the summary becomes release notes. For docs, tests, or tooling changes that do not need a release, use `npm run changeset -- --empty` instead. Missing changesets block CI; do not manually bump version files in ordinary PRs.

### Creating a release PR

Release PRs are opened by maintainers, not a bot. No GitHub App, PAT, or npm publishing is needed.

1. Update `main`, create a release branch, and ensure tracked changes are committed:
   ```bash
   git switch main
   git pull --ff-only
   git switch -c release/next
   npm ci
   npm run version
   ```
2. Review the generated `CHANGELOG.md` and version updates in `package.json`, `package-lock.json`, `manifest.json`, and `versions.json`. The command consumes all pending changesets and preserves historical minimum-app-version mappings. Empty changesets alone do not trigger a release. Historical releases are not backfilled into the changelog.
3. Run `npm run format`, `npm run lint`, `npm test`, and `npm run build`. Commit the generated changes, push the branch, and open a PR against `main`.
4. Wait for the required **test** and **build** checks, then merge when ready to publish. Release PRs are validated against the base branch's Changesets plan and need no additional changeset. Keep them limited to generated release files; change plugin code or `minAppVersion` in a normal PR first. If more changesets land on `main`, update the release branch and regenerate before merging.
5. CI on `main` builds and attests the plugin, creates the exact version tag (no `v`), and publishes `main.js`, `manifest.json`, and `styles.css` as individual GitHub release assets. Notes come from the new changelog entry. The npm package is private to prevent accidental npm publication; the GitHub repository and plugin releases remain public.

Published releases are left untouched. Failed uploads leave a draft that CI can resume: rerun the failed job for the same commit. You can also use **Actions → CI → Run workflow** on `main` when it still points to the intended release commit. Never reuse an existing tag for a different commit.

### Repository protection

`main` requires a pull request and passing **test** and **build** checks against an up-to-date branch. Force pushes and branch deletion are blocked. Another person's approval is not required, so a solo maintainer can merge their own release PR. The changeset requirement runs inside **test**. The repository's Actions PR-creation setting can remain disabled because maintainers open PRs themselves.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for the required changeset and verification steps.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Built with [SortableJS](https://sortablejs.github.io/Sortable/) for drag-and-drop functionality
- Inspired by the need for better task management in Obsidian Bases
