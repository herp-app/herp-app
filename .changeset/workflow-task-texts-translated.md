---
"web": patch
---

user: 🌍 The dialog of a workflow task shows its title, its description and its buttons in your language when there is a translation for them. The inbox shows the title the same way.
dev: 🧩 Workflow task texts (`title`, `description`, button labels) go through `translateKnown`: a text with a translation is shown translated, a text without one stays as it is and is not reported as untranslated, because a title often names a record. Translate the texts of a workflow by adding them to a translation file of its bundle.
