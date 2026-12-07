---
"api": minor
"web": minor
---
user: 🧩 The prefix and the suffix of a field can show data with pills, for example the code of the article a variant references. A pill of the record shows the same value in a form and in a display, and in a table every row shows its own.
user: 🧩 The format of a serial field is edited with pills. Its context pills offer the fields of the record being created.
dev: 🧩 Context alias: a contract can name `fallbackKeys`. `contentValues` falls back to `formValues`, per scope and only on read, so an inner scope still wins. `useFieldAffixes(field)` resolves prefix and suffix in every input and display widget. The serial format key `record` has a contract.
dev: 🐛 The field settings and the preview of a default value no longer publish their values as `formValues` into the scope of the designer. The form designer gives its live entity fields through `LayoutEntityProvider`.
