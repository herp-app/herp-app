---
"api": patch
"web": patch
---

admin: 🧩 App widgets stay after an app update. Before, the check that runs before an app update or "Reapply configuration" removed the app's widget types again, and herp showed the plain text widget instead (mails lost their paragraphs) until the next restart. When a field's widget type is unknown, herp now says it above the field, and it asks again after 30 seconds instead of keeping the answer for the whole session.
