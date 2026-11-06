---
"web": patch
---

admin: 🪟 A display keeps its record when the record changes while it is open. Before, after a live update (for example the entries of a timeline after a workflow wrote their records) the fields of the display lost their record: app widgets fell back to the text and `{{context(contentValues:…)}}` found nothing, until the page was opened again.
