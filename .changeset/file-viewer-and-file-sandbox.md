---
"api": minor
"web": minor
---

admin: 🛡️ Stored files no longer run as herp. An html, svg or xml file — an uploaded asset, a file on a workflow task, an attachment a workflow kept from a mail — opened from its link or in the asset preview used to run its scripts with the rights of whoever opened it. Every stored file but a PDF is now served sandboxed: it shows, but runs nothing and loads nothing from elsewhere; it is read only as the one type it was stored with, and a stored type that is not exactly one (such as "text/plain, text/html") makes it a plain download. Browsers that kept a file from before fetch it once more. The asset preview shows a text file as plain text (an html file as its source; a CSV no longer turns into a download), and a picture or video the browser cannot draw leaves the download hint instead of a broken element.
dev: 👁️ App widgets open files in herp's file viewer: `useOpenFile()({ blob, filename })` shows what the browser can draw (pictures, PDF, video, audio, text — text as plain text, so html never runs) in the modal assets open in, with a download button, and downloads any other type at once. Widget SDK 1.3.0.
