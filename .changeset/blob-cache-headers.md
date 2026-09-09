---
"api": patch
"web": patch
---
dev: ⚡ Asset blob and preview downloads carry an `ETag` (the content-addressed key) with `Cache-Control: private, no-cache`, so an unchanged file answers 304 without a body. The blob route no longer opens the stream twice per request.
