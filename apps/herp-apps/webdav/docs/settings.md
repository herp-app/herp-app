---
title: Settings
---

# Settings

The settings are on the app's page in herp, tab **Settings**. The app takes saved settings at once,
without a restart.

| Setting | Empty means | What it does |
| --- | --- | --- |
| Folders | no folders | The folder tree, see [The folder tree](folders.md). |
| Records per folder | 200 | The most records one folder lists. A folder can set its own limit (`listLimit`). |
| Listing cache (ms) | 1500 | How long the app reuses a folder listing. 0 switches it off. |
| Log every request | off | Writes every WebDAV request with its answer to the app's log. |
| Failure messages | see below | Tells users and admins why a request failed. |

## Listing cache

File managers ask for the same folder many times in a row. Finder, for example, looks into every
entry it shows. The app loads a listing once for all these questions and then reuses it for the
time of this setting. The time starts when the listing is loaded, so a big folder is never loaded
twice at the same time. Each user has their own listings, because each user may see other records.

A higher value makes big folders faster, because opening a record folder needs the listing of the
folder above. New and changed records then show up later. For folders with more than a few hundred
records, 30000 (30 seconds) is a good start. Finder keeps listings of its own for longer anyway.

## Log every request

Writes every request with its method, path, answer and time in milliseconds to
`logs/webdav-<date>.log` of the app. File managers do not show why they give up, and this log shows
what they asked and what the app answered. Switch it off again after the search, it writes a lot.

## Failure messages

File managers hide the reason of a failed request: Finder shows only a code like -8058. The app
therefore sends the reason to herp:

- **in the bell** of the user, as a plain message, for example that a folder holds a single file and
  the file has to be replaced,
- **in the system log** for the admin, with the technical details, for warnings and errors.

Missing files and the probes of file managers never cause a message.

| Setting | Empty means | What it does |
| --- | --- | --- |
| Send failure messages | on | Switches the messages off when unchecked. |
| Also write warnings and errors to the system log | on | The technical line for the admin. |
| Lowest severity in the bell | info | Only failures of this severity or higher reach the bell. |
| Quiet time per failure (ms) | 60000 | The same failure of the same user on the same path is reported once in this time. |
| Messages per user and minute | 10 | A file manager that tries again and again cannot flood the bell. |
