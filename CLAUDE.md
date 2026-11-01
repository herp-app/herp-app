
# General Development Rules

- _hid is the main identifier of a content beginning with its Type / Schema name and a Object.ID based hash number
- always use english even when the user suggests text in other languages.
- types are shared in ./packages/herp-types
- herp features are structure-independent: platform code (API core, field types, engines) never contains domain structure or domain logic. Domain structure and logic are implemented with herp features in the configuration — workflows are the designated tool for domain logic and automation. New backend code is only justified for generic platform capabilities.

---
paths:
  - "apps/api/src/**/*.ts"
  - "apps/api/src/**/*.spec.ts"
---

# API Development Rules

- A BaseCollection is the main Document instance that holds values and schemas and can link each other.
- Links can be resolved / populated by custom ReferenceValue type
- inside src/system all code can use Service singletons
- Providers are the layer that adds permission management on user basis.
- src/api can only interact with the system by using Providers.
- check src/system/utils folder to reuse helper needed allover the code.
- writing configuration files always with MigrationService.
- when registering new permissions ask user if the permission should be added to user role created on installation.
- When adding a field to a config schema (View/Form/Display/Dashboard/Layout/Menu/…), you must also whitelist it in that config's migration operation — both the ensureX writer (to persist it, and to delete the yml key when cleared) and hasXChanges (so the change is detected) in apps/api/src/system/migrations/configOperations/ — otherwise the field silently never reaches the yml.
- Add @file comments to describe the files purpose and task.


---
paths:
  - "apps/web/src/**/*.{ts, tsx}"
  - "apps/web/src/**/*.spec.ts"
---

# Web / UI Development Rules

- Routing is based on IMenu. Actions.
- State management uses Jotai. For the atom-design patterns (S: global singleton, P: scoped per instance via keyed atoms + React.createContext, H: history/undo-redo via createHistoryAtomStore). Atom splitting is preferred over reducers. History-designer contexts (FormDesigner, LayoutDesigner, ElementPlacer, MenuDesigner) keep a reducer because they share one dispatch for nested designers.
- For forms: `useFormField(path)` subscribes to a single field's atom (hot path for typing). `useFormAllFields()` aggregates -- use only where iteration over all fields is required.
- When creating user input always use <Form> component. Never build custom solutions! Use form by creating a hard coded schema. Also use good matching widgets for a field component. Overriding fields and inject custom component because no appropriate widget is available is possible and ask before execution.
- check /src/utils folder to reuse helper needed allover the code
- as soon a bug fix does not work by user response make this steps: 1. revert changes 2. add logs to get data flow infos and isolate bug 3. when isolated enough make a new fix.
- get stringified hid of a hid-value use the getHid function in /utils/helper

# General herp features and functionalities

- Pill-Selector context fields are scoped, not auto-detected: the designer's local data context differs from runtime, so each editor declares via dataInputScope which {{context(...)}} keys exist live (e.g. contentId only with a host record, so dashboards omit it; currentUser is always published at the root). The picker's available-keys gate reads the full merged context chain (useMergedDataContext), so parent-scope keys like currentUser are pickable even when the innermost instance is empty — and widgets with their own pill UI (e.g. the markdown editor) must forward formConfiguration.dataInputScope for the scope lever to apply.


# Workflow
- Be sure to typecheck when you're done making a series of code changes
- Prefer running single tests, and not the whole test suite, for performance

---
paths:
  - "packages/herp-ui/**"
---

# herp-ui Development Rules

- herp-ui is herp's own component kit, replacing MUI. packages/herp-ui/README.md has the conventions, component checklist and status table; packages/herp-ui/HANDOVER.md has the scope, the sweep and the open issues. Read them before larger changes.
- Behaviour (focus, keyboard, ARIA, popups, positioning) comes only from Base UI (`@base-ui/react`) or, for date/time and tree, React Aria Components. Never hand-build interactive behaviour, and never re-export Base UI / React Aria components, parts or types: consumers only see herp-ui's own props. Base UI docs: node_modules/@base-ui/react/docs/react/.
- herp-ui never imports MUI (`@mui/*`) or Emotion (`@emotion/*`): no `sx`, no `InputProps`, no ThemeProvider or theme context.
- A component is `src/components/<Name>/<Name>.tsx` + `<Name>.module.css`, written with `React.forwardRef` + `displayName` (React 18). It has its own small typed `<Name>Props`: native attributes via `Omit<…>`, string-union variants, boolean states, `className` on the root for layout only, and no outer margin on the root. Keep the names yml uses (typography variants, wrapper variants, badge colour keys).
- The kit takes already translated strings: no `useT`, no herp-types, no data fetching or form state inside herp-ui.
- Validity comes only from props (`error`): Base UI's native constraint validation must never mark a field invalid by itself (see TextField: `preventBaseUIHandler()` on Enter, `dirty={false}` on Field.Root).
- CSS: CSS Modules, camelCase classes, every rule inside `@layer herp.components { … }`. Colours, spacing, font sizes, line heights, letter spacing, radii and shadows only via `var(--herp-*)` (literal 1px borders / 2px outlines are fine). Style states via data attributes (`[data-disabled]`, `[data-invalid]`, `[data-focused]`, `[data-changed]`, `[data-locked]`, `[data-size]`). No `:global`, no hex/rgb/named colours.
- Tokens: edit only `src/tokens/tokens.ts`, then run `pnpm --filter herp-ui tokens`. Never hand-edit the generated `tokens.css`. A missing value becomes a new token, not a literal.
- Every component gets a gallery section (`gallery/sections/<Name>Section.tsx`, all states, imports from `../../src`, no element ids), one line in `GALLERY_SECTIONS`, one export line in `src/index.ts` and its row in the README status table.
- Specs sit next to the source. Component specs start with `// @vitest-environment jsdom` and render with react-dom + `React.act` (no Testing Library).
- Before finishing, run `pnpm --filter herp-ui tokens` (if tokens changed), `pnpm --filter herp-ui type-check`, `pnpm --filter herp-ui test`, `pnpm lint:css` and `pnpm --filter herp-ui check:imports`.
- Every new or changed file gets an `@file` comment after its imports (CSS: `/** @file … */` at the top). TypeScript `any` is forbidden, including specs. Use 4-space indentation and double quotes. New dependencies only after asking Johannes.

---
paths:
  - "apps/web/src/**"
---

# UI kit migration (feature/herp-ui)

- MUI is being replaced by herp-ui (packages/herp-ui, read from source via the "herp-source" condition, so no package build is needed). Never import `@base-ui/react` or `react-aria-components` here; use herp-ui. A component herp-ui does not have yet stays MUI for now, with a comment.
- The reference migration is components/fields/inputWidgets/string/FieldStringDefault.tsx (+ .module.css).
- Sweep mapping rules:
  - `Box`/`Stack` + `sx` layout, system props → herp-ui layout primitives (Stack/Inline/Grid) or a class in a co-located `*.module.css`. MUI spacing units (1 = 8px) → `--herp-space-*` (0.5→`0-5`, 1→`1`, 1.5→`1-5`, 2→`2`, 3→`3`, 4→`4`).
  - `Typography variant` → herp-ui `Text variant`, with the same variant names (yml uses them).
  - Hand-set font sizes/weights → one of the six text styles (title, heading, body, bodyStrong, label, caption), weights 400/500 only.
  - `theme.palette.*`, hex literals, `.Mui*` selectors, `styled(` → `var(--herp-*)` tokens in CSS Modules.
  - `@mui/icons-material/X` → `<Icon name="…" />` with the Material Icons ligature in snake_case (MailOutline → `mail_outline`). `fontSize="small"` → `size="md"`; default → `"lg"`.
  - `InputAdornment` → the herp-ui field's `startAdornment` / `endAdornment` props.
  - MUI `margin="normal|dense"` → a spacing class (padding) on the root. herp-ui roots have no outer margin.
  - Form `overrides` (`IFormOverrides`, still MUI-typed) → read through adapters like `getTextFieldOverrides` in components/fields/FieldUtils.ts. Do not retype IFormOverrides during the sweep.
  - Date pickers → herp-ui DatePicker; tree view → herp-ui Tree (React Aria), once they exist.
  - Translate with `useT()` in the app and pass the translated text into herp-ui.
- apps/web CSS Modules: camelCase, tokens only, unlayered (no `@layer`), checked by `pnpm lint:css`.
- Keep yml vocabulary valid (typography variants, wrapper variants, badge colour keys): configurations must not need a migration.
- When an area is MUI-free, add its folder to `MUI_FREE_PATHS` in packages/herp-ui/scripts/check-imports.ts in the same change that removes its last MUI import, then run `pnpm --filter herp-ui check:imports`.