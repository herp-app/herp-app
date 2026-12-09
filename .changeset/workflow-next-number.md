---
"api": minor
"herp-types": minor
---
admin: 🔢 A workflow can draw a number from a counter. The new node "Next number" prints it in a format like the one of a serial field, for example `R{{date(YY)}}{{index(invoiceNumber;5)}}`. Use it for a number a record gets later than its creation, such as an invoice number when the invoice is issued.
admin: 🔢 The workflow node "Next number" takes a scope too. Its values come from the job's context.
admin: 🔢 A drawn number stays drawn, also when a later node of the run fails. So write it to the record in the next node.
dev: 🧩 Node type `workflow/data/nextNumber` (config `format`, outputs `number` and `indices`). The format reads dates and the job's context. It must name at least one counter with `{{index(name;length)}}` and may not use `parentIndex`.
