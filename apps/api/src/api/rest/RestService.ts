import type { FastifyInstance } from 'fastify';
import Fastify from 'fastify';
import * as Configs from '../../serverconfig/index.js';
import { errorHandling } from './general/errorHandling.js';
import { registerPlugins } from './plugins/index.js';
import { registerRoutes } from './routes/index.js';

class RestService {

    private static instance: RestService;

    server: FastifyInstance;
    port: number;

    public static getInstance(): RestService {
        if (!RestService.instance) {
            RestService.instance = new RestService();
        }

        return RestService.instance;
    }
    
    private constructor() {
        this.port = Configs.getServerConfigs().port;
        
        this.server = Fastify({
            logger: false,
            // The default 1 MiB rejects a large record save (dynamic document
            // values, blocks with many entries) with a bare 413.
            bodyLimit: 16 * 1024 * 1024,
        });
        
    }

    public async start() {
        try {
            errorHandling(this.server);
            await registerPlugins(this.server);
            registerRoutes(this.server);

            await this.server.listen({ port: this.port, host: '0.0.0.0' });       
            await this.server.ready();
            const address = this.server.server.address();
            console.log(`server listening on ${typeof address === 'string' ? address : address.address + ":" + address.port}`);
            this.server.swagger();
        } catch (e) {
            console.error(e);
            process.exit(1);
        }
    }

    public getServer() {
        return this.server.server;
    }
}

export default RestService;