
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