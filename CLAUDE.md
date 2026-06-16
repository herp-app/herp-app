
# General Development Rules

- _hid is the main identifier of a content beginning with its Type / Schema name and a Object.ID based hash number
- always use english even when the user suggests text in other languages.
- types are shared in ./packages/herp-types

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


# Workflow
- Be sure to typecheck when you're done making a series of code changes
- Prefer running single tests, and not the whole test suite, for performance