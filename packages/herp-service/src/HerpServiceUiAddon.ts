// import type { PageFetcher } from './types/ui-pages.js';
import HerpServiceAddon from './HerpServiceAddon.js';
import HerpService from './HerpService.js';
import FastifyVite from '@fastify/vite';
import { uneval } from 'devalue'
import { renderToString } from 'react-dom/server'
import * as Path from "path";


/**
 * An addon that wires up a Next.js powered React UI to a HerpService instance.  It
 * takes care of locating the correct project root (where the Next.js project
 * lives) so consumers only have to install the addon – no extra
 * configuration required.  A custom root can still be supplied via the
 * `options` parameter when registering the addon.
 */
export default class HerpServiceUiAddon extends HerpServiceAddon {

    private _config!: any;
    private _service: HerpService<any>;
    private _uiBase: string;
    private _initialHookInstalled = false;  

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
    public override async register(service: HerpService<any>, options: { root?: string; uiBase?: string; } = {}): Promise<void> {
        this._service = service;
        this._config = service.configuration.get().server;
        const cfgPath = service.options?.configurationPath;
        this._uiBase = options?.uiBase ?? this._service.configuration.get().server.ui_base_path ?? "";
        const resolvedRoot = options.root
            ? options.root
            : cfgPath
                ? Path.resolve(cfgPath, "..", "..")
                : process.cwd();
        
        const fastify = service.service.fastify;

        await fastify.register(FastifyVite, {
            root: resolvedRoot,
            dev: process.env.NODE_ENV !== "production",
            //@ts-ignore
            renderer: this._renderer(),
        });

        this._service.service.fastify.get('/ui', (req, reply) => {
            return reply.html()
        })

        await this._service.service.fastify.vite.ready();
    }


    private _renderer() {


        const createRoute = ({ handler, errorHandler, route }, scope, config) => {
          const service = this._service;

          if (route.getServerSideProps) {
            // If getServerSideProps is provided, register JSON endpoint for it
            scope.get(`/json${route.path}`, async (req, reply) => {
              reply.send(
                await route.getServerSideProps({
                  req,
                  service,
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
                  service,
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
