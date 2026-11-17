---
"api": patch
---

dev: 🧹 The api is checked with eslint now, tslint is gone. `pnpm run lint` checks, `pnpm run lint:fix` also fixes braces, semicolons and spacing. The rules are in `apps/api/eslint.config.js`. A pull request with a lint error does not pass.
dev: 🧱 One run of `lint:fix` went over the whole api: missing braces, semicolons and wrong indentation. It changed no behaviour.
dev: 🚦 New rules for new code, so that one process can later serve more than one herp instance: no mutable state and no `getInstance()` at the top level of a module, `nconf` only in `src/serverconfig`, the `FileAdapter` only in adapters, no `setInterval`. `any` is an error too.
dev: 📋 The spots that broke a rule on the day it was switched on are listed in `apps/api/eslint-suppressions.json`. They stay allowed, a new spot fails. After you fixed a listed spot run `pnpm run lint:prune`. The list may only get shorter.
