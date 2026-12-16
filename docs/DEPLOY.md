# Build and run your own image

You do not need this to run herp: the released images are on Docker Hub, and the
[installation guide](https://herp.app/docs/install) explains how to use them. This page is for building
the core's image yourself, for example to test a change. How a release is made is in
[RELEASING.md](RELEASING.md).

## 1. Build the image

The build context is the **root of the repository**, the whole workspace is needed. The build
installs the dependencies, compiles the api, builds the web app and puts both into one image.

```bash
docker build -f apps/api/Dockerfile -t herp-app:dev .
```

The image of an app is built the same way with its own Dockerfile, also from the root:

```bash
docker build -f apps/herp-apps/pdf/Dockerfile -t app-pdf:dev .
```

The build needs several GB of memory. If it stops without a clear error, give Docker more memory.

### For several architectures

This needs a builder with the `docker-container` driver and a registry of your own, because a
multi-arch image cannot be loaded into the local image store:

```bash
docker buildx build --platform linux/amd64,linux/arm64 \
  -f apps/api/Dockerfile \
  -t <your-registry>/herp-app:<version> \
  --push .
```

## 2. Run it

Follow the [installation guide](https://herp.app/docs/install) in a folder of its own and put your image
into the compose file instead of `herpapp/herp-app`. To try it next to another herp, give it another
port on the host, for example `5080:5050`.

When the version of the image changes, the core runs the migrations that come with it once on the
next start. Try a new version on a copy of your data first, because migrations only run forwards.
