import type { IConfiguration } from "../index.js";
import type { IService } from "../interfaces/interfaces.js";
import HerpService from "herp-service";

export default class Adapter {

    public readonly name: string;
    public readonly config: IService;
    public readonly herp: HerpService<IConfiguration>;

    constructor (herp: HerpService<IConfiguration>, config: IService) {
        this.config = config;
        this.name = config.name;
        this.herp = herp;
    }

    public async install() {
        
    }

    public async init() {

    }

    public async query<T>(q: string, params?: any[]): Promise<T | undefined> {
            return undefined;
    }

}