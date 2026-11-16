import type { ConnectionDetails } from "herp-connect";

/**
 * @file The option and configuration types of HerpApp.
 * `IAppConfiguration` is the shape of the config.json of an app.
 * `IHerpAppOptions` is what `new HerpApp(options)` takes.
 */

export interface IAppConfiguration<C = {}> {
    connection: ConnectionDetails;
    server: {
      port: number;
      host: string;
      routePrefix?: string;
      ui_base_path?: string;
      /**
       * The port public routes are served on — the one an app's manifest declares as ingress.
       *
       * Only listened on when the app registers public routes; see {@link HerpApp.publicRoutes}.
       * Defaults to {@link DEFAULT_PUBLIC_PORT}.
       */
      publicPort?: number;
    }
    /**
     * The app's own settings (`app.app` in its config.json). Always an object: the SDK defaults
     * it to `{}`, so an app can read its keys on a fresh installation whose file carries only
     * the connection the core wrote.
     */
    app: C
}

/**
 * Runtime behaviour only — everything an app *ships* is declared in its manifest.
 *
 * There is no path here on purpose. A path in code is invisible to anyone who did not build the
 * image, and the same folders have to be found by the core, which never sees this file.
 */
export interface IHerpAppOptions {
    /**
     * The directory the manifest and the shipped folders are read from. Defaults to the process's
     * working directory — which in a container is the image's `WORKDIR`, the one place the core can
     * see as well, so both sides agree on where an app keeps its things without being told.
     *
     * Set it when the process is started from somewhere else than the app folder.
     */
    workdir?: string;
    cache?: {
        /** Enable or disable the GET request cache. Default: true */
        enabled?: boolean;
        /** Time-to-live in seconds. Default: 1 */
        ttl?: number;
    };
}
