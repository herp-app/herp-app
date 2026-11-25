---
"api": minor
"web": minor
"herp-types": minor
---
admin: 🔁 Workflow loops can sit inside loops, up to three levels, for example "for each position, for each step". An inner loop reads the item and index of every loop around it. All loops of a job share one budget of passes and node runs, and cancel and timeout are checked between passes on every level.
admin: ⚠️ Saving a workflow refuses nodes that can only finish by waiting (user tasks, delays) inside a loop, because a loop body never waits and they would always fail. It also refuses loops nested deeper than three levels.
admin: 🧭 The job trace shows each run inside a loop with its full path: every loop around it with its pass number.
dev: 🧩 An app node inside a loop gets an idempotency key per pass, with one `:<container>[<pass>]` part per loop level. A single loop level keeps the key it had before (`<job>:<node>:<container>[<pass>]`). herp-types has `WORKFLOW_MAX_CONTAINER_DEPTH`, `IWorkflowIterationStep` and `formatWorkflowIterationPath`.
