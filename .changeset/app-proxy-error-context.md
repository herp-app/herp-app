---
"api": patch
"web": patch
---
admin: 🔌 A request to an app that its container does not answer is logged with the app's name, the upstream, the path and the error code, and answered with the proxy's own status — instead of a bare "FastifyError" without any message.
