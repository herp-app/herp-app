---
"herp-app-mcp": patch
---

admin: 🧭 The AI Task form asks for the Label first. The Tool Name below it is still made from the label.
admin: ✍️ The Description is now a text area that grows with the text.
admin: 🧹 For the kind "Workflow" the form hides Target Bundle, Target Entity, Output Fields and Populate. A workflow task uses none of them. Values stored before stay in the record and are ignored.
admin: 🧭 Input Fields of a create task lists only the fields a tool can set: text, number, yes/no, date, day, single reference and enumeration. A field of another type that is already stored stays as a chip and can be removed.
admin: 🧭 The Trigger of a workflow task is picked from the manual triggers of the chosen workflow that have a key. Before, the key had to be typed. The field is not shown when the workflow has no manual trigger with a key.
admin: ⚠️ This version needs a herp core that knows the option "Field types" of the field selectors and the widget "Workflow trigger selector".
dev: The stored record of a task is unchanged. `CREATE_PARAMETER_TYPES` in `mcpServers.ts` names the field types a create tool takes, and a spec keeps the list of the form widget the same.
