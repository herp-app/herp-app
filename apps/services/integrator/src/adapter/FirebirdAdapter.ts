import type { IService } from "../interfaces/interfaces.js";
import type { ConnectionPool } from "node-firebird";
import type { IConfiguration } from "../index.js";
import HerpService from "herp-service";
import Adapter from "./Adapter.js";
import Fb from "node-firebird";

type Update = {ID: number; FTABLE: string; FID: number; DONE: number};

interface IEventListeners {
    update: Array<(data: Update) => void>;
}

export default class FirebirdService extends Adapter {

    private _pool: ConnectionPool;

    constructor(herp: HerpService<IConfiguration>, config: IService) {
        super(herp, config);

        this._pool = Fb.pool(5, this.config);
        console.log("Connected to firebird", this.config);
    }   

    private listeners: IEventListeners = {
        update: [],
    };

    public async install() {
        // check if already installed
        const tables = await this.query<Array<{"RDB$RELATION_NAME": string}>>(`
            select rdb$relation_name
            from rdb$relations
            where rdb$view_blr is null
            and (rdb$system_flag is null or rdb$system_flag = 0);
        `, undefined, {silent: true});

        if (tables && tables.find(item => item.RDB$RELATION_NAME === "HERPSYNC")) return;

        // installing crawler table
        await this.query(`
            CREATE TABLE HERPSYNC (
                id int not null primary key,
                ftable varchar(250) not null,
                fid int not null,
                done int
            );
        `, undefined, {silent: true});

        // auto index increment generator
        await this.query("CREATE GENERATOR GEN_HERPSYNC;", undefined, {silent: true});

        // increment id when adding new content
        await this.query(`
            CREATE TRIGGER HERPSYNC_ID FOR HERPSYNC BEFORE INSERT
                AS
                BEGIN
                    IF ((NEW.ID IS NULL) OR (NEW.ID = 0)) THEN NEW.ID = GEN_ID(GEN_HERPSYNC,1);
                END;
        `, undefined, {silent: true});
    }

    public async init() {
            // Watch for changes in the db
            setInterval(async () => {
                try {
                    const result = await this.query(`SELECT * FROM HERPSYNC WHERE DONE = 2`, []);
                    if (result) {
                        const jobs = result as Array<Update>;
                        for (const job of jobs) {
                            this.query(`UPDATE HERPSYNC
                                        SET DONE = 1
                                        WHERE ID = ${job.ID}`, [], {silent: true});
                            this.listeners.update.forEach(cb => cb(job));
                        }
                    }
                } catch (e) {
                    console.log(e);
                }
              
            }, 3000);
    }

    public async query<T>(q: string, params?: any[], options?: {silent?: boolean}): Promise<T | undefined> {
        try {
            return await new Promise((resolve, reject) => {
                this._pool.get((err, db) => {
                    if (err) return reject(err);
                    db.query(q, params ?? [], (err, result) => {
                        db.detach();
                        if (err) return reject(err);
                        resolve(result as T);
                    });
                });
            });
        } catch (e) {
            if (!options?.silent) {
                console.log("Query Error", q, params, e);
            }
        }
        
        return undefined;
    }

    public on<T extends keyof IEventListeners>(eventName: T, callback: IEventListeners[T][number]) {
        this.listeners[eventName].push(callback);
    }

    public off<T extends keyof IEventListeners>(eventName: T, callback: IEventListeners[T][number]) {
        const fnIndex = this.listeners[eventName].findIndex(fn => fn === callback);
        this.listeners[eventName].splice(fnIndex, 1);
    }

}