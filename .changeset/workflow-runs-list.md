---
"api": minor
"web": minor
"herp-types": minor
---

admin: 📋 New admin page Workflows › Runs lists the runs of all workflows, newest first. Chips on top count the runs per status, and a click on one filters the table. The table shows each run's workflow, status, priority, concurrency, debug flag, trigger user and duration. It reloads every 10 seconds. A click on a run opens its workflow in the designer, straight in trace mode.
admin: 🔢 The workflow card of the admin overview counts all running and failed runs. Before, it showed at most one running and six failed. Its chips open the run list filtered on that status.
dev: 🧾 `GET /api/workflows/jobs` returns slim run summaries without trace, context and snapshot, and takes `skip` for paging. `length` is the total count. The full job stays at `/api/workflows/jobs/:jobId`. New `GET /api/workflows/jobs/counts` returns the number of runs per status, optionally for one `workflowHid`.
