---
"api": minor
"herp-types": minor
---
admin: 🔗 A workflow can start other workflows. The new node "Start other workflows" sends a signal name, and every active workflow with the new trigger "Started by another workflow" on that name gets a run of its own. So you hang your own steps onto the workflow of an app without changing it, and an app update keeps them.
admin: 📦 The started workflow reads what the caller handed over as `trigger.data`, and `trigger.caller` names the workflow and the run that sent the signal. Several listening workflows start in the order of the number at their trigger, then by name.
admin: 👤 A started run acts as the "run as" user of its workflow. Without one it acts as the user of the calling run.
admin: 🛑 Workflows start each other at most five levels deep, and no workflow starts a second time in the same chain. Either stops the calling run with a message that says so.
admin: ⏩ The node goes on at once and does not wait for the started runs. It works inside loops, so a workflow hands many records to other workflows, one run each.
dev: 🧩 Node type `workflow/logic/startWorkflows` (config `signal`, `onFailure`, input `data`, outputs `started`, `count`, `dropped`, `failed`) and trigger type `workflow/trigger/startedByWorkflow` (config `signal`, `order`). No route fires the trigger: only a running workflow does.
