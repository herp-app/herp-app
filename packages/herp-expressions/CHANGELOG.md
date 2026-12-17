# herp-expressions

## 0.2.1

### Patch Changes

- 50ed67b: 📖 Every package has a README on npm, with what it is for and an example.

## 0.2.0

### Minor Changes

- 96e148c: 🔢 A counter in a serial format can count per value. `{{index(productSku;4;scope:record:/product.code)}}` keeps one running number per product, so every product starts at 1. The scope names one or more record paths, separated by commas. Each combination of their values gets a counter of its own, named `productSku:<value>…`. A format without a scope counts as before.
  🔢 A scoped counter takes the settings of its base name (`productSku.counter.yml`: start, period, kind). The Counters card on the System dashboard lists the scoped counters folded under their base name, and the counter picker offers only the base name.
  🔢 A scope value is what the format prints for that path. When the format prints the path with a `defaultValue:`, a missing value counts as that default. Otherwise a missing scope value fails the create, and no number is drawn.
  🔢 The configuration refuses a format whose counter cannot be picked: a `:` in a counter name, a scope that cannot be read, a scope with another context than `record:` in a serial field, and one counter with two different scopes in one format. A number field's counter default (kanban weights) takes no scope.
  🧩 herp-expressions: `IndexExpression.scope` (`Array<{ contextKey, path }>`), parsed from and written back to the third parameter of `index`. `indexDrawKey(expression)` is the key the drawn value is handed in under in `indices`: the name, plus the scope for a scoped index. Also `parseIndexScope` and `indexScopeText`.
  🧩 `ICounterInfo.scopes` (herp-types) lists the scoped counters of a base name in `GET /api/system/counters`. The `databaseScript` helpers have `counters.scopedName(base, values)` and `counters.resetScope(base)`, which sets the base counter and all its scoped counters to 0.

### Patch Changes

- 13489d2: 🐛 A translated text keeps a value with `$&`, `$'` or `$$` in it as it is. Before, such a value (a question, a name) was mangled when it was put into the text.

## 0.1.0

### Minor Changes

- 58b3e4b: ✂️ New context transform "truncate": `{{context(contentValues:/body;;truncate:120)}}` shortens a text to at most 120 characters for displays, labels and workflows. Line breaks and repeated spaces become single spaces, a cut prefers the last word end near the limit and ends in "…" (counted within the 120). A missing value takes its default value first (`defaultValue:-;truncate:120`), numbers are shortened as text, lists and records stay as they are. A pill takes one transform: count and truncate together, or a length that is not a positive whole number, leave the value untransformed. In the pill settings, pick "Truncate" next to "Count" and enter the length (an invalid length keeps the last valid one); the markdown editor now keeps a pill's transform as well.
  🧰 herp-expressions exports `readContextTransform`, `normalizeContextTransform` and the types `ContextTransform` (the written form, `count` or `truncate:N`) and `ContextTransformSpec` (decoded); the transforms live in `contextTransforms.ts`.
