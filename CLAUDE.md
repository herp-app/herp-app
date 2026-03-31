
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


---
paths:
  - "apps/web/src/**/*.{ts, tsx}"
  - "apps/web/src/**/*.spec.ts"
---

# Web / UI Development Rules

- Routing is based on IMenu. Actions.
- Contexts uses always react-tracked and reducer immer.
- check /src/utils folder to reuse helper needed allover the code


# Workflow
- Be sure to typecheck when you're done making a series of code changes
- Prefer running single tests, and not the whole test suite, for performance