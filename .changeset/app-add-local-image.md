---
"api": patch
---

📦 Adding a managed app now also works with an image that is only on this host. When the pull fails but the image is already there, herp uses that image and the add dialog says so in its log. This helps with an image built on this host and with a registry that is down. The same goes for the images of the sidecars. Without a local image a failed pull is still an error.
