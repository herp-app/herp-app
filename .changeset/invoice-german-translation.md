---
"herp-app-invoice": minor
---

🇩🇪 The invoice app speaks German: it ships the German texts of its invoice page, form, list, fields, menus, workflows, workflow nodes and tasks. Words other apps translate too keep their German there, for example "Anzahl" and "Stückpreis".
New `config/translation.invoice.de.yml`. A spec fails when a text of the config, the manifest, a workflow node or a task has no German text, and when a German text is no longer used.
