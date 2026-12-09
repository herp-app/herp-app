---
title: Working with files
---

# Working with files

Files live only in files folders (the kinds "Files of a field" and "Files of dynamic values"). All
other folders come from the folder tree in the settings.

| You do | What happens in herp |
| --- | --- |
| Open or copy a file | The file is read from herp. |
| Drop a new file into a files folder | A new asset is created and linked to the field. In a folder for several files it is added, in a folder for one file it is the file, as long as the folder is empty. |
| Save over a file | The asset gets a new version. The old version stays in herp. |
| Rename a file | The asset gets the new name. A file can be renamed only within its folder. |
| Delete a file | The file is removed from the field and the asset is deleted. |
| Create, copy or move a folder | Refused. The folders come from the settings. |

## What the app refuses

- **A file with an extension the asset type does not allow.** The app refuses it before the upload
  starts, and the bell says which extensions are allowed.
- **A second file in a folder for one file.** Replace the file instead: drop one with the same name.
- **Removing the last file of a field that needs one.** Replace it instead.
- **New files in a folder without an asset type.** The folder can be read, but not written.

In every case the user's herp bell says why. The file manager itself shows only a code or "no
access".

## Files that are never stored

Systems and editors write helper files next to the real ones: `.DS_Store` and `._…` on macOS,
`Thumbs.db` and `desktop.ini` on Windows, the lock files of Office (`~$…`) and LibreOffice
(`.~lock…#`), swap and backup files of vim and emacs, and downloads that are not finished yet
(`.crdownload`, `.part`, `.download`). The app accepts them, so the save of the editor works, but
never stores them. Only names that are clearly such helper files are left out, a file a user really
stored is never hidden.

## Good to know

- **File types.** Most file managers do not say what kind of file they send. The app then takes the
  type from the extension, so herp can show previews of images and PDFs.
- **Many files at once.** Dropping several files into one folder at the same time is safe: they are
  linked one after the other, and none gets lost.
- **Umlauts.** Folder and file names with umlauts work on every system.
- **Editing in place.** Programs that save straight to the file (TextEdit, most image tools) work.
  Programs that save to a temporary file first and then rename it over the original (Office, for
  example) may fail. For those, copy the file to your computer, edit it and drop it back.
