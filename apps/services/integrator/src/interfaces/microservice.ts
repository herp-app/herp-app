
/* * * * * * * * * * * * * * * * * * * * * * * * * * * * * * * 
 *  MICROSERVICE STUFF
 * * * * * * * * * * * * * * * * * * * * *  * * * * * * * * * */

import type { IService } from "./interfaces.js";

export interface IConfiguration {
    hostname: string;
    port: number;
    herp_uri: string;
    ui_base_path?: string;
    id: string;
    user: string;
    password: string;
    services: Array<IService>;
    hashTable: {
        dialect: 'mysql' | 'postgres' | 'sqlite' | 'mariadb' | 'mssql' | 'db2' | 'snowflake' | 'oracle';
        host: string;
        port?: string;
        username?: string;
        password?: string;
    } | {
        dialect: 'sqlite';
        storage: string;
    };
}