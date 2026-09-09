---
"api": patch
"web": patch
---
dev: ⚡ System log lines are appended asynchronously and in order instead of with a synchronous write that blocked the event loop on every logged error — including each routine 400/403 the REST error handler logs.
