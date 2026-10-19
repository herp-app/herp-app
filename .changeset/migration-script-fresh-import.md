---
"api": patch
---
dev: ⚙️ A migration run on demand (`POST /api/system/migrations/:mid/run`) imports the script as it is on disk; before, a script the process had already run (at boot or on an earlier call) executed its cached copy.
