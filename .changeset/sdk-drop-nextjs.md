---
"herp-app": patch
---

dev: 📦 The app SDK no longer pulls in Next.js: the unused `@fastify/nextjs` plugin and the `next` peer are gone, and the app Dockerfiles install only runtime dependencies into the image, which shrinks an app image by roughly half.
