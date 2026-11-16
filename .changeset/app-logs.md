---
"api": minor
"web": minor
"herp-types": minor
---

admin: 🖥️ New tab "Container log" on the page of an app. It shows the last lines of the container log, stderr lines in red. You can pick 200, 1000 or 5000 lines, filter the lines, and switch on "Live" to get new lines every 3 seconds. The tab is there only for an app that herp runs itself and that has a container (so not before the install, and not after a failed update), and only for users with the right "App: logs". The right is given to no role on installation.
admin: 🔐 Apps should never write secrets or credentials to their log. The log is shown as it is, nothing is hidden.
dev: 🖥️ New `GET /api/apps/:id/logs?tail=&since=` (right "App: logs") answers `IListResponse<IAppLogLine>` with `IAppLogLine { stream, time, line }` in herp-types. `tail` is kept between 1 and 5000 (200 when not sent). `since` is the time of the last line you have. That line comes again, so drop lines with a time that is not newer. Times are UTC with nine digits after the second, so they compare as strings. The answer is never cached. An app that herp does not run answers 400, and so does an app that herp runs but that has no container yet ("App x has no container yet"). A log that cannot be read (log driver `none` or `syslog`) answers 503 with the reason of docker. `container` only takes `app` for now.
dev: 🐳 Container runtime: new `logs(containerId, { tail, since })`. Docker reads the log once with times and splits the 8-byte frames in the pure `runtime/demuxLogs.ts`. The fake runtime keeps a log per container, the none runtime refuses with runtimeUnavailable.
