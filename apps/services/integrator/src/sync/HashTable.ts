import type { ModelStatic, Options } from 'sequelize';
import type { IConfiguration } from '../index.js';
import type { IValues } from 'herp-types';
import { DataTypes, Model, Sequelize } from 'sequelize';
import Crypto from "crypto";
import HerpService from 'herp-service';

interface IHashTable {
    id: number;
    syncId: string;
    herp?: string | null;
    table?: string | null;
}

export type HashModel = Model<IHashTable, Omit<IHashTable, "id">>;


export default class HashTable {
    private _config: IConfiguration;
    private _connection: Sequelize;

    private _models: Map<string, ModelStatic<HashModel>> = new Map();

    get models() {
        return this._models;
    }

    get connection() {
        return this._connection;
    }

    constructor(private _service: HerpService<IConfiguration>) {
        this._config = this._service.configuration.get().service;
        this._connection = new Sequelize(this._config.hashTable as Options);
    }

    public async init() {
        console.log("Connected to Hashtable", this._config.hashTable);
        await this._connection.authenticate();
    }

    public async createHashtable(name: string): Promise<ModelStatic<HashModel>> {
        const model = await this._connection.define<HashModel>(name, {
            id: {
              type: DataTypes.INTEGER,
              allowNull: false,
              primaryKey: true,
              autoIncrement: true
            },
            syncId: {
                type: DataTypes.STRING,
                allowNull: false,
            },
            herp: {
              type: DataTypes.STRING
            },
            table: {
              type: DataTypes.STRING
            }
          }, {
            // Other model options go here
          });

          await this._connection.sync();

          this._models.set(name, model);

          return model;
    }

    public async hasTableChanged(db: ModelStatic<HashModel>, id: string, data: {[key: string]: unknown}): Promise<boolean> {
        // Check if data is changed
        const hash = await db.findAll({
            where: {
                syncId: id
            },
        });

        const newHash = Crypto.createHash("md5").update(JSON.stringify(data), 'utf8').digest("hex");
        if (hash && hash.length === 1) {
            if (hash[0].dataValues?.table && newHash === hash[0].dataValues.table && hash[0].dataValues.herp !== null) {
                return false;
            }

            await db.update({ table: newHash }, {
                where: {
                    syncId: id,
                }
            });
        }

        if (hash && hash.length === 0) {
            await db.create({ syncId: id, table: newHash });
        }
        return true;
    }

    public async hasHerpChanged(db: ModelStatic<HashModel>, id: string, data: IValues): Promise<boolean> {
         // Check if data is changed
         const hash = await db.findAll({
            where: {
               syncId: id
            },
        });

        const newHash = Crypto.createHash("md5").update(JSON.stringify({...data, updatedBy: "", updatedAt: ""}), 'utf8').digest("hex");
        if (hash && hash.length === 1) {
            if (hash[0].dataValues?.herp && newHash === hash[0].dataValues.herp && hash[0].dataValues.table !== null) {
                return false;
            }

            await db.update({ herp: newHash }, {
                where: {
                  syncId: id,
                }
              });
        }

        if (hash && hash.length === 0) {
            await db.create({ syncId: id, herp: newHash });
        }
        return true;
    }

    


}