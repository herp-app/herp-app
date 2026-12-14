---
title: Connect a drive
---

# Connect a drive

## The app password

File managers know only a user name and a password. The password of this app is a herp api key:

```
<key id>.<secret>
```

1. In herp, open **API Keys** in the menu and create a key.
2. Put the id of the key (24 characters, 0–9 and a–f), a dot and the secret together.
3. Use that as the password. The user name is not checked, the system only shows it.

The drive then works with the rights of the user who owns the key. Removing the key in herp closes
the drive for everyone who uses it.

## The address

The app serves the drive on its own port (7100 in the app, the operator maps it to a host port). The
drive is below `/dav/`:

| Client | How to connect |
| --- | --- |
| macOS Finder | **Go → Connect to Server** (⌘K), `https://<host>/dav/` |
| Windows Explorer | **Map network drive**, `https://<host>/dav/`. Windows needs HTTPS for a password. It also limits a file to 50 MB unless the registry value `FileSizeLimitInBytes` is raised. |
| Linux | `sudo mount -t davfs https://<host>/dav/ /mnt/herp`, or `davs://<host>/dav/` in GNOME or KDE |

Put HTTPS in front of the port, for example with the reverse proxy of the server. The password goes
with every request. The drive does not run through herp's own proxy or herp Cloud.

For a local test without HTTPS, macOS connects to `http://localhost:<port>/dav/` as well.

## When something looks wrong

**Finder shows old content.** Finder keeps folder listings for a while, even when the app has
changed in the meantime. Eject the drive and connect again. When Finder says the drive is in use,
eject it in the terminal with `diskutil unmount force /Volumes/<name of the drive>`. Close the files
that are open from the drive first: what is still being written is lost.

**A save fails with a code like -8058, or "you don't have the required access rights".** File
managers do not show the reason. Look into the herp bell: the app sends the reason there. An admin
finds the technical details in the system log. If neither helps, switch on **Log every request**
(see [Settings](settings.md)).

**A folder shows fewer records than expected.** A folder lists at most as many records as its limit
(see "How many records a folder lists" in [The folder tree](folders.md)). Its sort decides which
records these are. The app writes a warning to its log when it cuts a listing.

**A folder is missing.** The folder editor lists the folders it cannot serve below the tree, with the
reason. The app leaves them out, with everything below them.
