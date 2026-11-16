---
title: Own Gotenberg
---

# Own Gotenberg

Use an own Gotenberg when the sidecar is not enough, for example for corporate fonts.

## Switch from the sidecar

1. Run your Gotenberg where the app can reach it: in the docker network of herp, or on another host
   by its url.
2. On the page of the app, tab **Configuration**, set **Own Gotenberg URL**, for example
   `http://my-gotenberg:3000`. Save. The next document already uses it.
3. The sidecar is not needed any more. Turn it off: at the install, untick it in the step
   **Sidecars**. Later, use **Choose sidecars** on the app page and then **Save & redeploy**.

To go back, clear **Own Gotenberg URL** and turn the sidecar on again.

## Fonts

Put the fonts into your own image:

```dockerfile
FROM gotenberg/gotenberg:8.37.0
USER root
COPY fonts/ /usr/local/share/fonts/corporate/
RUN fc-cache -f
USER gotenberg
```

Then use the font name in the template, for example in its `css`:
`body { font-family: "Corporate Sans", sans-serif; }`.

## Basic auth

When your Gotenberg is reachable by others, protect it with basic auth. Gotenberg turns it on with
the flag `--api-enable-basic-auth` and reads user and password from the env
`GOTENBERG_API_BASIC_AUTH_USERNAME` and `GOTENBERG_API_BASIC_AUTH_PASSWORD`.

Set the same user and password in the app settings **Basic auth user** and **Basic auth password**.
The app sends them only when both are set. When they do not fit, the workflow fails with
"Gotenberg answered HTTP 401 (check the basic auth settings of the app)".

## Timeout

Gotenberg stops a request after 30 seconds by itself. When you raise **Timeout per document**
above this, also start your Gotenberg with a longer `--api-timeout`, for example
`--api-timeout=120s`.

Back to the [start](index.md).
