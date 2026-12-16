---
"api": minor
"web": minor
"herp-types": minor
---

user: 🐢 Mass work of workflows no longer holds up what people do. A workflow can run in the background, and everything it starts runs in the background too. A button you press or a record you save runs first.
🐢 New workflow setting `priority` (`normal` or `background`), in the workflow designer next to the concurrency. The runner claims normal runs first and background runs only while none waits. Background runs never take the last of its four slots.
🐢 A background run hands its priority on. The runs it starts by signal are background runs, and so are the workflows its writes trigger. A write an app makes itself over REST does not count as a write of the run.
🔗 New concurrency policy `coalesce`. It works like `queue`, but a start joins a run of its key that the same trigger started for the same user and tenant and that has not begun. The start is answered with that run. The run keeps the data of the first start, so use the policy for workflows that load what they work on.
⏫ A normal run that waits for an older background run of its key lends it its priority, with `queue` and with `coalesce`.
🧩 A job carries `priority`. A content event carries `cause`: the job that made the write and whether it runs in the background. Jobs stored before this version count as normal.
