// import type { PageFetcher } from '../types/ui-pages.js';
import HerpAppAddon from './HerpAppAddon.js';
import type HerpApp from '../HerpApp.js';
import FastifyVite from '@fastify/vite';
import { uneval } from 'devalue'
import { renderToString } from 'react-dom/server'

/**
 * @file The UI addon.
 * It serves a React frontend of the app through @fastify/vite,
 * with server side rendering and the data for hydration.
 */


/**
 * An addon that wires up a Next.js powered React UI to a HerpApp instance.  It
 * takes care of locating the correct project root (where the Next.js project
 * lives) so consumers only have to install the addon – no extra
 * configuration required.  A custom root can still be supplied via the
 * `options` parameter when registering the addon.
 */
export default class HerpAppUiAddon extends HerpAppAddon {

    private _config!: any;
    private _app: HerpApp<any>;
    private _uiBase: string;
    private _initialHookInstalled = false;  

    /**
     * Register the UI addon with the given app.  During registration the
     * Next.js integration is set up by registering the @fastify/nextjs
     * plugin.  If no root is explicitly provided, the app's working
     * directory is used.  This makes it possible to mount a React frontend
     * without writing any additional configuration in your app.
     *
     * The Next.js app is expected to live under `src/client` relative to the
     * project root.  Inside that directory a standard Next.js `pages/` folder
     * should contain your React pages.  To expose these pages at `/ui/*` the
     * addon registers a catch‑all route via `fastify.next('/ui/*')` after the
     * plugin has been registered.
     *
     * @param app The HerpApp instance to augment with UI support.
     * @param options Optional settings.  Currently only `root` is supported
     *                and can be used to override the computed project root.
     */
    public override async register(app: HerpApp<any>, options: { root?: string; uiBase?: string; } = {}): Promise<void> {
        this._app = app;
        this._config = app.configuration.get().server;
        this._uiBase = options?.uiBase ?? this._app.configuration.get().server.ui_base_path ?? "";
        const resolvedRoot = options.root ?? app.workdir;
        
        const fastify = app.app.fastify;

        await fastify.register(FastifyVite, {
            root: resolvedRoot,
            dev: process.env.NODE_ENV !== "production",
            //@ts-ignore
            renderer: this._renderer(),
        });

        this._app.app.fastify.get('/ui', (req, reply) => {
            return reply.html()
        })

        await this._app.app.fastify.vite.ready();
    }


    private _renderer() {


        const createRoute = ({ handler, errorHandler, route }, scope, config) => {
          const app = this._app;

          if (route.getServerSideProps) {
            // If getServerSideProps is provided, register JSON endpoint for it
            scope.get(`/json${route.path}`, async (req, reply) => {
              reply.send(
                await route.getServerSideProps({
                  req,
                  app,
                }),
              );
            });
          }
          scope.get(route.path, {
            // If getServerSideProps is provided,
            // make sure it runs before the SSR route handler
            ...route.getServerSideProps && {
              async preHandler (req, reply) {
                req.serverSideProps = await route.getServerSideProps({
                  req,
                  app,
                });
              },
            },
            handler,
            errorHandler,
            ...route
          });
        }
        
        const createRenderFunction = ({ createApp }) => {
          // createApp is exported by client/index.js
          return ({ app: server, req, reply }) => {
            // Server data that we want to be used for SSR
            // and made available on the client for hydration
            const serverSideProps = req.serverSideProps
            // Creates main React component with all the SSR context it needs
            const app = createApp({ serverSideProps, server, req, reply }, req.url)
            // Perform SSR, i.e., turn app.instance into an HTML fragment
            const element = renderToString(app)
            return {
              // Server-side rendered HTML fragment
              element,
              // The SSR context data is also passed to the template, inlined for hydration
              hydration: `<script>window.hydration = ${uneval({ serverSideProps })}</script>`
            }
          }
        }

        return {
            createRenderFunction,
            createRoute
        }
    }
}
