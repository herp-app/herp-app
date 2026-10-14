---
"api": patch
---
admin: 📦 The hourly app update check asks the registry anonymously for the image's digest before it pulls, so an unchanged image is no longer downloaded and Docker Hub's pull limit stays free. A registry that cannot be reached is reported once in the system log and the check pulls as before; a registry that refuses the question, no longer has the image or is rate-limiting is reported once and nothing is pulled. A registry with a private certificate authority needs `NODE_EXTRA_CA_CERTS` on the api container (see deploy/README.md).
