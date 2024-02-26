import Fastify, { FastifyInstance } from 'fastify';
import * as Configs from '../../serverconfig';
import { errorHandling } from './general/errorHandling';
import { registerPlugins } from './plugins';
import { registerRoutes } from './routes';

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
            logger: false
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