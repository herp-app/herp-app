---
"api": patch
"herp-app": patch
---

dev: 👤 A workflow's app node forwards the job's user (its runAs, else the one who triggered it) to the app under `x-herp-caller`, and the app SDK hands it to the node's execute handler as `request.caller` — so what an app stores in a workflow run can name that user as its author instead of the app.
