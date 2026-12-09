---
"api": minor
"web": minor
"herp-expressions": minor
"herp-types": minor
---

admin: 🔢 A counter in a serial format can count per value. `{{index(productSku;4;scope:record:/product.code)}}` keeps one running number per product, so every product starts at 1. The scope names one or more record paths, separated by commas. Each combination of their values gets a counter of its own, named `productSku:<value>…`. A format without a scope counts as before.
admin: 🔢 A scoped counter takes the settings of its base name (`productSku.counter.yml`: start, period, kind). The Counters card on the System dashboard lists the scoped counters folded under their base name, and the counter picker offers only the base name.
admin: 🔢 A scope value is what the format prints for that path. When the format prints the path with a `defaultValue:`, a missing value counts as that default. Otherwise a missing scope value fails the create, and no number is drawn.
admin: 🔢 The configuration refuses a format whose counter cannot be picked: a `:` in a counter name, a scope that cannot be read, a scope with another context than `record:` in a serial field, and one counter with two different scopes in one format. A number field's counter default (kanban weights) takes no scope.
dev: 🧩 herp-expressions: `IndexExpression.scope` (`Array<{ contextKey, path }>`), parsed from and written back to the third parameter of `index`. `indexDrawKey(expression)` is the key the drawn value is handed in under in `indices`: the name, plus the scope for a scoped index. Also `parseIndexScope` and `indexScopeText`.
dev: 🧩 `ICounterInfo.scopes` (herp-types) lists the scoped counters of a base name in `GET /api/system/counters`. The `databaseScript` helpers have `counters.scopedName(base, values)` and `counters.resetScope(base)`, which sets the base counter and all its scoped counters to 0.
