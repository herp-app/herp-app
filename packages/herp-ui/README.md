# herp-ui

herp's own component kit. The components get their behaviour (focus, keyboard, ARIA, popups) from
[Base UI](https://base-ui.com) (`@base-ui/react` 1.9). React Aria Components 1.22 covers what Base UI
lacks: date/time fields and trees. They are styled with CSS Modules, and every value comes from
design tokens exposed as CSS variables. herp-ui replaces MUI in `apps/web`, one area at a time.
During the transition both live side by side.

> **Designer or new to the kit?** Start with [HANDOVER.md](./HANDOVER.md): the goal, your scope, the
> sweep and the open decisions. This README is the reference: commands, consumption, conventions
> and the component checklist. [PROTOCOL.md](./PROTOCOL.md) lists where a component departs from
> MUI's structure and why, for the merge review.

---

## What herp-ui is, and what it is not

**It is**

- components with a small, typed herp API (`TextField`, `Icon`, …), each with a matching CSS Module;
- the design tokens (`src/tokens/tokens.ts`, generated into `tokens.css`) and the cascade layer order;
- the **gallery**, which shows every component in every state, in light and dark and in both densities.
  It needs no herp API and no database.

**It is not**

- a re-export of Base UI or React Aria. Consumers never import or see them, so swapping the library
  later only touches herp-ui;
- MUI. There is no MUI or Emotion, no `sx`, no `InputProps`/`slotProps` and no ThemeProvider or theme
  context;
- herp logic. There is no `herp-types`, no data fetching and no form state: `useFormField` and
  friends stay in the app's input widgets, which adapt a field to a kit component. There are no
  translations either: the kit gets **already translated strings**, and `useT()` stays in the app;
- page CSS. There is no global reset. `styles.css` only declares the layer order and loads the
  tokens. Spacing *around* a component is the caller's job: component roots have no outer margin.

## Commands

You need Node 22 or newer (the Docker images pin Node 24) and pnpm 10.14 (`corepack enable`).
Run `pnpm install --frozen-lockfile` once at the repo root. Always install with `--frozen-lockfile`:
the lockfile also lists in-house apps (`apps/his-apps`) that not every checkout has, and a plain
`pnpm install` without them drops their entries.

| Command | What it does |
|---|---|
| `pnpm --filter herp-ui dev` | Starts the gallery at **http://127.0.0.1:3110**. The port is strict, so a taken port is an error rather than a silent move (3100 belongs to the local Gotenberg container). |
| `pnpm --filter herp-ui tokens` | Regenerates `src/tokens/tokens.css` from `src/tokens/tokens.ts`. |
| `pnpm --filter herp-ui build` | Runs `tokens`, then the Vite library build to `lib/` (`index.js`, `tokens.js`, one `herp-ui.css`), then the declarations via `tsc -p tsconfig.build.json`. `lib/` is gitignored. |
| `pnpm --filter herp-ui type-check` | Runs `tsc --noEmit` over `src/`, `gallery/`, `scripts/` and the configs. |
| `pnpm --filter herp-ui test` | Runs Vitest: the token pipeline (including the stale check of `tokens.css`) and the component specs. |
| `pnpm --filter herp-ui check:imports` | The import guard (see [Guardrails](#guardrails)). |
| `pnpm lint:css` (repo root) | Runs stylelint over `packages/herp-ui/{src,gallery}/**/*.css` and `apps/web/src/**/*.module.css`. |

**Before every commit**, run `type-check`, `test`, `lint:css` and `check:imports`. None of them runs
in CI, turbo or a git hook yet, so you have to run them yourself.

## How apps consume herp-ui

### apps/web: from source

`apps/web` depends on `"herp-ui": "workspace:*"` and reads the kit from **source**, not from
`lib/`. The package's `exports` carry a custom condition, `herp-source`, that points at `src/`:

```jsonc
// packages/herp-ui/package.json
".":            { "herp-source": "./src/index.ts",         "types": "./lib/index.d.ts",        "import": "./lib/index.js" },
"./tokens":     { "herp-source": "./src/tokens/tokens.ts", "types": "./lib/tokens/tokens.d.ts", "import": "./lib/tokens.js" },
"./styles.css": { "herp-source": "./src/styles.css",       "default": "./lib/herp-ui.css" }
```

- `apps/web/vite.config.ts` sets `resolve.conditions: ["herp-source", ...defaultClientConditions]` and
  `resolve.dedupe: ["react", "react-dom"]`, so the app and the kit always share one React.
  `apps/web/vitest.config.ts` repeats both and adds the condition for `ssr` too.
  `apps/web/tsconfig.json` sets `customConditions: ["herp-source"]`.
- The result: an edit in `packages/herp-ui` hot-reloads in the running app. The app, its tests and
  its type-check need **no herp-ui build**.
- `src/index.tsx` and `src/mobile/main.tsx` import `herp-ui/styles.css` once, which gives the layer
  order and the tokens. Each component's CSS Module comes with the component.
- `<html data-theme>` is set by `useDocumentTheme` (`apps/web/src/ui/themes/useDocumentTheme.ts`) in
  `Initializer` and in the `/install` shell. It mirrors MUI's `palette.mode`, so herp-ui follows dark
  mode live. The mobile entry sets `<html data-density="comfortable">` before anything renders.
- In the app, CSS Module class names are Vite's defaults (`_control_1o0lx_51`). The gallery and `lib/`
  use the readable `herp-control-x1y2z` instead.

### Other consumers: the built `lib/`

Run `pnpm --filter herp-ui build`, then:

```ts
import "herp-ui/styles.css";            // once, at the entry: layer order, tokens and every component style (lib/herp-ui.css)
import { TextField, Icon } from "herp-ui";
```

React, react-dom, `@base-ui/react` and `react-aria-components` stay imports in `lib/index.js`, and the
consumer provides them. `herp-ui/tokens` exports only the `herpTokens` object and its types. It is
meant for code that needs token values in JS, later the React Native screens. `herpTokens` is also
exported from `herp-ui` itself.

### App widgets: shared through the import map

App widgets render with the host's instance of herp-ui, just as they do with React and MUI:

- `packages/herp-widget/src/shared.ts` lists `herp-ui` among the shared modules. The host build
  publishes `/herp-shared/herp-ui.js`, and the page's import map points the bare specifier `herp-ui`
  at it. A widget bundle leaves `herp-ui` external and ships **no CSS**, because the host loads the
  kit's styles.
- Widgets import from `herp-ui` only. The `herp-widget/vite` preset refuses every subpath
  (`herpUiDeepImportGuard`) except `herp-ui/styles.css`, because a subpath would bundle a second,
  unstyled copy of the kit.
- In dev, herp-ui is not pre-bundled by esbuild (`prebundle: false`). Vite serves it as source, just
  like the host's own code.
- Known gap: see "CSS of facade-only components" in [HANDOVER.md](./HANDOVER.md#9-known-open-issues).

## File layout

```
packages/herp-ui/
├── README.md, HANDOVER.md, PROTOCOL.md (departures from MUI, for the review), PAGES.md (sweep page by page)
├── package.json           exports (herp-source condition), scripts, Base UI / React Aria deps
├── vite.config.ts         dev = gallery on 127.0.0.1:3110; build = library into lib/
├── vitest.config.ts       specs under src/, CSS Modules with plain class names
├── tsconfig.json          type-check of src, gallery, scripts, configs
├── tsconfig.build.json    declarations into lib/
├── scripts/
│   ├── build-tokens.ts    tokens.ts → tokens.css
│   └── check-imports.ts   import guard, incl. MUI_FREE_PATHS
├── src/
│   ├── index.ts           public entry: one export line per component
│   ├── styles.css         @layer herp.tokens, herp.components + tokens.css
│   ├── tokens/
│   │   ├── tokens.ts      THE source of all token values
│   │   ├── tokens.css     generated, committed, never edited by hand
│   │   └── renderTokensCss.ts (+ .spec.ts)  naming rule and the stale check
│   ├── utils/cx.ts        joins class names: cx(styles.root, cond && styles.x, className)
│   ├── utils/accent.ts    the accent palette's keys and how other MUI colour names map onto them
│   ├── utils/timeValue.ts the plain time values "HH:mm" and "YYYY-MM-DDTHH:mm" (no zone), minute step, min / max
│   └── components/
│       ├── TextField/     TextField.tsx, TextField.module.css, TextField.spec.tsx
│       ├── Text/          Text.tsx, Text.module.css, Text.spec.tsx
│       ├── Stack/         Stack.tsx, Stack.module.css
│       ├── Grid/          Grid.tsx, Grid.module.css, Grid.spec.tsx (also covers Stack)
│       ├── Button/        Button.tsx, Button.module.css, Button.spec.tsx (also covers IconButton), Spinner.tsx (internal)
│       ├── IconButton/    IconButton.tsx, IconButton.module.css
│       ├── Tooltip/       Tooltip.tsx, Tooltip.module.css, Tooltip.spec.tsx
│       ├── Link/          Link.tsx, Link.module.css
│       ├── Avatar/, Badge/, Breadcrumbs/, Collapse/, Divider/, List/, Menu/, PageHeader/, Popover/, Skeleton/, Switch/
│       ├── Chip/, SectionCard/, FieldRow/, FieldRowList/, FactStrip/, SidebarRail/, Activity/   the detail page parts
│       ├── FlowNode/                     the workflow designer's node face
│       ├── FieldFrame/    internal: label, control box, helper / error shared by the field components
│       ├── ToggleGroup/   ToggleGroup.tsx, ToggleGroup.module.css, ToggleGroup.spec.tsx
│       ├── Segmented/     internal: Segmented.module.css, the segment strip look of ToggleGroup and MenuSegmentedItem
│       ├── Select/, Autocomplete/
│       ├── DatePicker/    DatePicker, DateTimePicker (same box and styles), CalendarBody (internal: the popup's days and years)
│       ├── TimeField/     TimeField, useTimeDraft (internal: draft, minute step, min / max, shared with DateTimePicker)
│       ├── DateRangeField/ DateRangeField (a range as text + popover with all day, start, end, seconds, zone)
│       └── Icon/          Icon.tsx, Icon.module.css
└── gallery/
    ├── index.html, main.tsx   page + entry (Roboto from @fontsource)
    ├── gallery.css            Material Icons @font-face, page base
    ├── Gallery.tsx (+ .module.css)  toolbar: section links, theme, density
    ├── settings.ts            theme/density options, localStorage, <html> attributes
    ├── Tile.tsx (+ .module.css)     TileGroup / TileGrid / Tile building blocks
    └── sections/              one <Name>Section.tsx per component + index.ts (registry)
```

The gallery's Vite `publicDir` is `apps/web/static`, which is where the Material Icons font file comes
from.

## CSS conventions

- **One CSS Module per component**, next to it: `<Name>.module.css`, imported as `styles`. Class names
  are **camelCase** (`styles.helperText`).
- **Every rule sits inside `@layer herp.components { … }`.** `styles.css` declares the order
  `herp.tokens, herp.components`. App CSS is unlayered and therefore always beats the kit, with no
  specificity tricks. That is why an app's `className` can place a component without a fight.
- **Values come from tokens.** Colours, spacing (margin, padding, gap), font sizes, line heights,
  letter spacing, radii and shadows are only ever written as `var(--herp-*)`. `0`, literal `1px`
  borders and `2px` outlines are fine. If no token fits, add one to `tokens.ts` rather than writing a
  literal.
- **States are data attributes on the root**, styled as `.root[data-x] .part`. Base UI sets
  `data-disabled`, `data-invalid`, `data-focused`, `data-popup-open`, `data-highlighted` and others.
  herp-ui sets its own as `""`/`undefined` (`data-changed`, `data-locked`, `data-size`,
  `data-position`). There are no state classes.
- **Focus** is one look everywhere: `outline: 2px solid var(--herp-color-focus-ring); outline-offset: 2px`
  on `:focus-visible`, or on `:focus-within` for a box such as the TextField control.
- **No `:global`** and no hex, `rgb()` or named colours outside the tokens. Roots have **no outer
  margin**.
- Each CSS file starts with a `/** @file … */` comment.
- The CSS Modules of `apps/web` follow the same value rules but stay **unlayered**, because they are
  consumers.

Example (to show the pattern; this is not a planned Chip API):

```css
/**
 * @file Styles of the herp-ui Chip: a pill with a label; tone and disabled state from data attributes.
 */
@layer herp.components {
    .root {
        display: inline-flex;
        align-items: center;
        gap: var(--herp-space-0-5);
        min-height: var(--herp-size-control-height-small);
        padding-inline: var(--herp-space-1-5);
        border: 1px solid var(--herp-color-border-control);
        border-radius: var(--herp-radius-pill);
        font-size: var(--herp-text-label-size);
        line-height: var(--herp-text-label-line-height);
        font-weight: var(--herp-text-label-weight);
        letter-spacing: var(--herp-text-label-letter-spacing);
        color: var(--herp-color-text);
    }

    .root[data-tone="primary"] {
        border-color: var(--herp-color-primary-text);
        color: var(--herp-color-primary-text);
    }

    .root[data-disabled] {
        color: var(--herp-color-text-disabled);
    }
}
```

## Theming and density

Theming is done with **attribute switches** on CSS variables. There is no React context, so it works
the same in widgets, in SSR and without React.

| Attribute | Values | Set by |
|---|---|---|
| `data-theme` | `light` (also the default on `:root`), `dark` | apps/web: `useDocumentTheme` on `<html>`, from the MUI theme's mode |
| `data-density` | none = compact (desktop default), `comfortable` = touch (48/40px controls, 16px input text) | the mobile entry on `<html>` |

- **Nested themes work.** Any element with `data-theme="dark"` (or `"light"`) re-declares the colour
  tokens for its subtree. Density works the same way. The gallery's "Side by side" view uses this:
  each pane carries its own `data-theme`.
- An element that switches theme must also **paint its own** `background-color: var(--herp-color-surface)`
  and `color: var(--herp-color-text)`. The inherited `color` was already resolved by the parent, so it
  does not change with the tokens.
- Components never read the theme in JS. If code really needs a value (a canvas, say), it uses the
  `herpTokens` object.

## Tokens

`src/tokens/tokens.ts` is the **single source**. Every leaf becomes a custom property named after its
path, with camelCase turned into kebab-case:

| tokens.ts | CSS variable |
|---|---|
| `base.space["1-5"]` | `--herp-space-1-5` (12px) |
| `base.size.controlHeightSmall` | `--herp-size-control-height-small` |
| `base.text.bodyStrong.lineHeight` | `--herp-text-body-strong-line-height` |
| `themes.light.color.textMuted` | `--herp-color-text-muted` (light value) |
| `densities.comfortable.size.controlHeight` | `--herp-size-control-height` under `[data-density="comfortable"]` |

The groups are:

- `base` → `:root`: space (`0-5` 4px, `1` 8px, `1-5` 12px, `2` 16px, `3` 24px, `4` 32px), radius,
  size (control heights, icon sizes, toolbar), font (`sans` Roboto, `icons` Material Icons), the
  **six text styles** (`title`, `heading`, `body`, `bodyStrong`, `label`, `caption`, each with size,
  line height, weight and letter spacing, plus `input.size`), and elevation (shadows).
- `themes.light` → `:root, [data-theme="light"]` and `themes.dark` → `[data-theme="dark"]`, both
  holding the colours. Give both themes the **same keys**.
- `densities.<name>` → `[data-density="<name>"]`, overriding base tokens.

The workflow:

1. Edit `src/tokens/tokens.ts`.
2. Run `pnpm --filter herp-ui tokens`. This rewrites `src/tokens/tokens.css`; never edit that file by hand.
3. Run `pnpm --filter herp-ui test`. The stale check fails if `tokens.css` does not match `tokens.ts`.
4. Commit `tokens.ts` **and** `tokens.css` together. The generated file is committed because the app
   and the gallery read herp-ui from source.

The gallery's **Tokens** section reads `herpTokens`, so a new token shows up there without any
gallery change.

## Adding a component: checklist

Use `TextField` as the pattern (`src/components/TextField/`).

1. **Behaviour from Base UI or React Aria.** Pick the Base UI part (see the status table below). Use
   React Aria Components only for date/time and tree. Never hand-build interactive behaviour (menus,
   comboboxes, focus traps, popups). Base UI's docs ship with the package, in
   `node_modules/@base-ui/react/docs/react/components/<name>.md` and `…/handbook/` (styling, forms,
   composition), which a Claude Code session can read offline.
2. **Never re-export** Base UI or React Aria components, parts or types from `src/index.ts`.
   Consumers only get herp-ui's own props.
3. **Files:** put `src/components/<Name>/<Name>.tsx` and `<Name>.module.css` (and `<Name>.spec.tsx`
   when there is a behaviour contract) in one folder. Every file gets an `@file` comment placed after
   the imports; CSS files start with it.
4. **`React.forwardRef`** (we are still on React 18) plus `<Name>.displayName = "<Name>"`:
   ```tsx
   export const Chip = React.forwardRef<HTMLSpanElement, ChipProps>(function Chip(props, ref) { … });
   Chip.displayName = "Chip";
   ```
5. **Props contract**, in the TextField style:
   - one exported `interface <Name>Props` that extends the native element's attributes with
     `Omit<…>` of whatever it redefines, and has a JSDoc line per prop;
   - variants as string unions (`size?: "medium" | "small"`) and states as booleans (`error`,
     `changed`, `locked`, `disabled`);
   - no `sx`, no `InputProps`, no MUI names that are only there out of habit, but keep the names that yml
     uses (typography variants, wrapper variants `card/paper/outlined/plain`, badge colour keys);
   - texts as `React.ReactNode`/`string`, **already translated**;
   - `className` lands on the root and is for layout only, and the root has no outer margin;
   - native props (`name`, `placeholder`, `aria-*`, handlers) reach the native element.
6. **Validity only from props.** Base UI's native constraint validation must never mark a field
   invalid on its own. TextField skips Base UI's Enter handler (`event.preventBaseUIHandler()`) and
   sets `dirty={false}` on `Field.Root`, and its spec covers both paths. Every field component built
   on `Field.Root` needs the same treatment: build it on the internal `FieldFrame`
   (`src/components/FieldFrame/`), which holds the label, the control box, the helper text, the
   required mark and this rule for TextField, Select and Autocomplete.
7. **States as data attributes** on the root, and **CSS** per the conventions above.
8. **Gallery:** add a new `gallery/sections/<Name>Section.tsx` that shows every state in
   `TileGroup` / `TileGrid` / `Tile`, imports herp-ui only from `../../src` and sets no element ids
   (the side-by-side view renders it twice), plus **one line** in `GALLERY_SECTIONS`
   (`gallery/sections/index.ts`).
9. **Export line** in `src/index.ts`:
   `export { Chip, type ChipProps } from "./components/Chip/Chip";`
10. **Spec**, when the component promises behaviour. Specs sit next to the source. A DOM spec starts with
    `// @vitest-environment jsdom` and renders with `react-dom/client` and `React.act`, because there
    is no Testing Library. See `TextField.spec.tsx`.
11. **Checks:** `pnpm --filter herp-ui type-check`, `pnpm --filter herp-ui test`, `pnpm lint:css`,
    `pnpm --filter herp-ui check:imports` (and `tokens` first if you touched tokens).
12. **Update the status table** below.
13. **Departs from MUI?** Components follow MUI's structure (component split, prop names,
    composition) unless there is a reason not to. Every departure gets an entry in
    [PROTOCOL.md](./PROTOCOL.md); a big structural one is agreed with the maintainer first.

Further rules: TypeScript `any` is forbidden (specs included); code, comments and gallery texts are in
English; 4-space indentation and double quotes. New dependencies only after agreeing with the maintainer,
because they change the lockfile.

## Guardrails

- **stylelint** (`stylelint.config.mjs` at the root, run with `pnpm lint:css`): camelCase classes; no
  hex, named colours or `rgb()`/`hsl()`/…; no `px`/`rem`/`em` in margin, padding, gap, font,
  font-size, line-height, letter-spacing or border-radius; `box-shadow` only `none` or
  `var(--herp-*)`; `:global` is reported. The generated `tokens.css` is exempt. Nothing checks yet
  that herp-ui rules sit inside `@layer herp.components`, so that one is up to you.
- **check:imports** (`scripts/check-imports.ts`). There is no ESLint in this repo, so the import rules
  live in this script, which reads imports with TypeScript's pre-processor:
  - `@base-ui/react` and `react-aria-components` may only be imported inside herp-ui;
  - `@mui/*` and `@emotion/*` may never be imported inside herp-ui (`src/`, `gallery/`);
  - `@mui/*` may not be imported below any path in `MUI_FREE_PATHS`. Once a sweep area is MUI-free,
    add its folder there **in the same change** that removes its last MUI import.

## Component status

The first-cut set. **Sweep entry** marks the most-used MUI components in `apps/web`:
the sweep starts once all of them are covered.

| Component | Behaviour from | Status | Sweep entry |
|---|---|---|---|
| TextField | Base UI Field (+ Input via `Field.Control`) | **done**: label above, helper/error, `changed`, `locked`, sizes, adornments, `multiline` (with `autoResize` / `maxRows` it grows with its text); used by `FieldStringDefault` | yes |
| Icon | none (Material Icons font ligature) | **done**: sm/md/lg, decorative or labelled | yes (replaces `@mui/icons-material`) |
| (InputAdornment) | — | **done** as TextField's `startAdornment` / `endAdornment` props | yes |
| Text (typography) | none | **done**: six styles + MUI variant names, role colours, `noWrap`, `align` | yes (Typography) |
| Stack / Grid | none | **done**: Stack (MUI props, token gap), Grid (12 columns, MUI spans, CSS Grid); `Inline` = `Stack direction="row"` | yes (Box, Stack, Grid) |
| Button | Base UI Button | **done**: text / outlined / contained, four tones, three sizes, icons, `loading` (replaces LoadingButton), `fullWidth` | yes |
| IconButton | Base UI Button | **done**: round, five tones, three sizes, `href` renders a link | yes |
| Tooltip | Base UI Tooltip | **done**: MUI shape (`title` + child), twelve placements, names an unnamed child | yes |
| Chip | none (Base UI Button when clickable) | **done**: filled (soft) / outlined, palette, semantic and picked colours, clickable with `selected`, removable; StatusChip | yes |
| Link | none (native `<a>` / `<button>`) | **done**: underline modes, colours, text styles via `variant`, button form | |
| Field / FormHelper | Base UI Field, Fieldset | internal **FieldFrame** (label, box, helper / error) shared by TextField, Select, Autocomplete; a public Field for other controls is open | yes (FormHelperText) |
| Select | Base UI Select | **done**: shared field frame, `options` array, `emptyOption`, `multiple`, option icons, option `group` headings | |
| Combobox / Autocomplete | Base UI Combobox / Autocomplete | Autocomplete **done** (Base UI Combobox): objects, server search, loading, multiple as chips | |
| Checkbox | Base UI Checkbox | **done**: `label`, `indeterminate`, `shape="round"` (single choice look), disabled; CheckboxGroup open | |
| Table | none (native table elements) | **done**: TableContainer (`outlined`), Table (`size`, `stickyHeader`), TableHead/Body/Row (`hover`, `selected`), TableCell (`align`, `padding`, `sortDirection`), TableSortLabel, TablePagination | |
| Switch | Base UI Switch | **done**: `onCheckedChange`, `label`, two sizes | |
| Radio | Base UI Radio, RadioGroup | **done**: `RadioGroup` (`value`, `onValueChange`, visible `label` or `aria-label`, `row`, `disabled`, `readOnly`, `name`) and `Radio` (`value`, `label`, optional `description` below it, `disabled`); arrow keys move the choice | |
| ToggleGroup | Base UI ToggleGroup, Toggle | **done**: single choice as segments in a toolbar, `options` (label, icon, tooltip; the label stays the name), `iconOnly` (label as name + tooltip), two sizes, disabled; one option always chosen; look shared with MenuSegmentedItem | |
| NumberField | Base UI NumberField | open | |
| Popover | Base UI Popover | **done**: `open` / `anchorEl` / `onClose`, `placement` | |
| Menu | Base UI Menu | **done**: MUI's `open` / `anchorEl` / `onClose`, MenuItem with icon, selected, link; MenuSwitchItem (on / off setting); MenuSegmentedItem (a few choices as icon segments in one row); MenuGroup (heading over items); `trailingAction` (an icon action at an item's row end) | |
| ContextMenu | Base UI ContextMenu | **done**: the Menu's items on right-click / long press at the pointer, from the keyboard (context-menu key, Shift+F10) below the element; `disabled`, `onOpenChange` | |
| Dialog | Base UI Dialog, AlertDialog | **done**: `open` / `onClose(event, reason)`, `maxWidth` xs–xl, `fullWidth`, `fullScreen`, `role="alertdialog"`, `initialFocus`, `onOpenChangeComplete`, `keepMounted`; DialogTitle, DialogContent (`dividers`), DialogContentText, DialogActions | |
| Drawer | Base UI Drawer | open | |
| Tabs | Base UI Tabs | **done**: Tabs + Tab (bar alone), TabContext + TabList + TabPanel (linked panels), icons start/top or alone, `scrollable` / `fullWidth`, vertical | |
| Accordion / Collapse | Base UI Accordion, Collapsible | Collapse **done** (`in`); Accordion open | |
| Toast | Base UI Toast | open | |
| Progress / Spinner | Base UI Progress (spinner: CSS) | **done**: LinearProgress, CircularProgress (determinate / indeterminate, five colours, `size`); the Button keeps its own internal spinner | |
| Skeleton | none | **done**: text, rectangular, rounded, circular | |
| Badge | none | **done**: count, dot, `max`, three colours, `pulse` (a dot sends out three rings every 2 s; still under reduced motion) | |
| Alert | none (`role="alert"` / `status`) | **done**: four severities, `standard` / `outlined`, AlertTitle, `icon`, `action`, `onClose` | |
| Card / Surface | none | open | |
| List / ListItem | none (Base UI Button for interactive items) | **done**: List, ListItem (`divider`), ListItemButton (button, link with `href`, or `element="div"`: a `<div>` with button behaviour for rows that hold links or buttons; `variant="result"`: the full-width compact row of a result list, the chosen row only tinted), ListItemIcon, ListItemText, ListSubheader | |
| Divider | Base UI Separator | **done** | |
| Avatar | Base UI Avatar | **done**: Avatar (accent colours, four sizes: xsmall 20px for a field's label line), AvatarGroup | |
| Breadcrumbs | none (`<nav>` + `<ol>`) | **done** | |
| PageHeader | none | **done**: breadcrumb, media, title, subtitle, meta, actions | |
| SectionCard | Base UI Collapsible | **done**: icon, title, meta, description, three variants, collapsible, custom toggle icons, title as toggle, `collapseDisabled` (no toggle, content stays mounted); hides the divider under its header | |
| FieldHighlight | none (context) | **done (kit)**: ring in an accent colour around every kit field's box inside it (presence, 2026-11-26); own focus wins, a nested one without colour clears it | |
| FieldRow | none | **done**: label | value row, left or top, container-responsive, top-aligned in edit mode; no divider of its own; `labelEnd` at the end of the label's first line (presence avatars) | |
| FieldRowList | none | **done**: stacks field rows and draws the lines between read-mode rows (none above the first, none in edit mode) | |
| FactStrip / FactCell | none | **done**: auto-fitting strip, locked (no changed marker) | |
| FlowNode | none | **done (kit)**: workflow canvas node as a card: kind icon square in an accent tint, kind as icon tooltip, title, comment, details; selected, error, dimmed | |
| SidebarRail | Base UI Accordion | **done (kit)**: sections as an accordion (one open), each with icon, title, count, actions; fixed footer; collapsed 48px strip with one icon + count badge per section | |
| ActivityGroup, ActivityItem | none | **done**: month heading and events (icon circle, text, meta) for an activity section | |
| DatePicker / DateField | React Aria Components | **done**: DatePicker (typed segments by locale + calendar popup, ISO date value, `minDate` / `maxDate`, all field states); range open | |
| TimeField | React Aria Components | **done**: typed time segments, hour cycle by locale, value "HH:mm" (24 h text, no zone), `minuteStep` (arrow keys step, typed minutes round), `minTime` / `maxTime`, all field states | |
| DateTimePicker | React Aria Components (DatePicker, minute granularity) | **done**: date and time segments + the DatePicker's calendar popup (a picked day keeps the time), local value "YYYY-MM-DDTHH:mm" without zone (the caller converts with herp-times), `minuteStep`, `minDate` / `maxDate`, all field states | |
| DateRangeField | React Aria Components (via DatePicker / DateTimePicker), Base UI (Popover, Switch, Autocomplete) | **done**: the range as caller-formatted text in a read-only box + calendar button; popover with all day, start, end (last day for all day), seconds fields (`withSeconds`), a zone chooser folded to a button (`foldTimeZone`), Clear (`onClear`) and Close; plain local strings, reports each change on its own, the edit rules stay with the caller; translated `labels` | |
| Tree | React Aria Components | open | |
