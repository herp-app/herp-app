---
title: WebDAV Access
---

# WebDAV Access

The app shows herp records as folders of a network drive. A file manager like Finder or Explorer
connects to it. Folders are records or lists of records, and files are the assets in the fields of
those records. A file put into a folder is linked to the record at once.

```
file manager (Finder, Explorer, davfs2)
        │  user name + app password
        ▼
WebDAV Access (its own port, for example 7100)
        │  every request signed with the user's api key
        ▼
herp  →  permissions of that user  →  records and assets
```

The app has no rights of its own. Every request runs with the api key of the user who connected,
so a user sees and changes only what they may see and change in herp. With tenants, the tenant is a
part of the folder tree and not a security limit.

## Pages

- [Connect a drive](connect.md): the app password, the address, and what to do when Finder shows old
  content.
- [The folder tree](folders.md): the folder editor in the settings and every kind of folder, with
  examples.
- [Settings](settings.md): records per folder, the listing cache, the request log and the failure
  messages.
- [Working with files](files.md): what happens when a file is added, saved, renamed or removed, and
  what the app refuses.

## First steps

1. Open the app's page in herp, tab **Settings**, and build the folder tree under **Folders**. You can
   also paste a tree you already have in the JSON view.
2. Make sure the port of the app is reachable (with HTTPS in front of it, see
   [Connect a drive](connect.md)).
3. Each user creates an api key in herp and connects with it as the password.

When a user's save fails, the reason is in their herp bell. An admin finds the technical details in
the system log.
