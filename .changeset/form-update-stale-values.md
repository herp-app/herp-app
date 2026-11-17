---
"web": patch
---

user: 🩹 After "Update" a form no longer sometimes jumps back to the values from when the page was opened. A page reload was needed to see the saved values again.
dev: 🔁 New helper `refetchSettled` in `apps/web/src/utils`. It refetches a query and waits until a fetch really finished. When another refetch of the same query cancels the fetch, for example the live refresh of a `content:update` event, it joins the newer fetch with `cancelRefetch: false`. A plain `refetch()` came back with the old data in that case. The form reload after a save uses it. When the fetch still did not finish after its joins, the form keeps the values it has and is not seeded again.
