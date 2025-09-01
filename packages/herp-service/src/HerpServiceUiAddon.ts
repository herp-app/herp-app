import HerpServiceAddon from './HerpServiceAddon.js';
import HerpService from './HerpService.js';
// Import the Next.js integration instead of the Vite integration.  This
// plugin allows Fastify to serve a Next.js application alongside the
// normal API routes.  See the @fastify/nextjs documentation for details.
import FastifyNext from '@fastify/nextjs';
import * as Path from 'path';

/**
 * An addon that wires up a Next.js powered React UI to a HerpService instance.  It
 * takes care of locating the correct project root (where the Next.js project
 * lives) so consumers only have to install the addon – no extra
 * configuration required.  A custom root can still be supplied via the
 * `options` parameter when registering the addon.
 */
export default class HerpServiceUiAddon extends HerpServiceAddon {

    private _config?: any;

    /**
     * Register the UI addon with the given service.  During registration the
     * Next.js integration is set up by registering the @fastify/nextjs
     * plugin.  If no root is explicitly provided, the project root will be
     * determined from the HerpService configuration path.  This makes it
     * possible to mount a React frontend without writing any additional
     * configuration in your service.
     *
     * The Next.js app is expected to live under `src/client` relative to the
     * project root.  Inside that directory a standard Next.js `pages/` folder
     * should contain your React pages.  To expose these pages at `/ui/*` the
     * addon registers a catch‑all route via `fastify.next('/ui/*')` after the
     * plugin has been registered.
     *
     * @param service The HerpService instance to augment with UI support.
     * @param options Optional settings.  Currently only `root` is supported
     *                and can be used to override the computed project root.
     */
    public override async register(service: HerpService<any>, options: { root?: string } = {}): Promise<void> {
        this._config = service.configuration.get().server;
        // resolve the Fastify instance once so we can register the Next.js plugin
        const fastify = service.service.fastify;

        // derive a root folder for the Next.js project.  If a root option is
        // provided, honour it.  Otherwise derive it from the configuration path
        // by going up one directory from the configuration file (which typically
        // resides in a `configuration/` folder).
        let nextRoot = options.root;
        if (!nextRoot) {
            const cfgPath = service.options?.configurationPath;
            if (cfgPath) {
                const configDir = Path.dirname(cfgPath);
                nextRoot = Path.resolve(configDir, '..');
            } else {
                nextRoot = process.cwd();
            }
        }

        // The directory passed to the Next.js plugin should point at the
        // Next.js app.  We assume it resides at `src/client` within the
        // project root.  Feel free to override this by passing a custom
        // root to the addon during registration.
        const nextDir = nextRoot;

        // Determine whether we're running in development mode.  The plugin
        // accepts a `dev` flag which instructs Next.js to run its dev server
        // with HMR enabled.  We mirror the behaviour of @fastify/vite by
        // checking for the `--dev` flag on process.argv.
        const dev = process.argv.includes('--dev');

        // register the @fastify/nextjs plugin.  When it is ready, Next.js
        // exposes a `.next()` decorator on the Fastify instance which we
        // can use to map Fastify routes to Next.js pages.  We pass the
        // computed `dir` and `dev` options.
        const BASE = service.configuration.get().server.ui_base_path ?? "";
        console.log("Config", {
            dir: nextDir,
            dev,
            logLevel: "error",
            basePath: BASE,
        });
        fastify.register(FastifyNext as any, {
            dir: nextDir,
            noServeAssets: true,
            dev,
        }).after(() => {
            //@ts-ignore
            fastify.next(`${BASE}/*`);
            //@ts-ignore
            fastify.next(`${BASE}/`);
            
            //@ts-ignore
            fastify.next(`${BASE}/_next/*`, (app, req, reply) => {
              // your code
              app.getRequestHandler()(req.raw, reply.raw).then(() => {
                reply.hijack()
              })
            })
        });
    }

    public pages() {
        // pages() can later be extended to expose UI pages metadata to the service
    }
}

