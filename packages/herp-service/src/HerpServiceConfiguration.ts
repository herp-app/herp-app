import Nconf from 'nconf';
import * as Fs from 'fs';

export default class HerpServiceConfiguration<C, N extends Record<string, Record<string, any>> = {}> {

    private _configuration: C;

    private _namespaces?: N;

    constructor(private _configPath: string, defaultSettings?: Partial<C>) {
        /**
         * Dynamical Configuration
         * Handle the configuration that can be changed per instance. Using nconf for this feature.
         */
        Nconf.use('memory');

        //
        // load configurations from arguments
        //
        Nconf.argv();

        //
        // load configurations from environment variables
        //
        Nconf.env({
            separator: '__',
            lowerCase: true,
        });

        //
        // load configuration from file based on node_env
        //
        if (Fs.existsSync(this._configPath)) {
            Nconf.file(this._configPath);
        }

        //
        //  setting defaults
        //
        if (defaultSettings) {
            console.log("Defaults", defaultSettings);
            Nconf.defaults({service: defaultSettings});
        }

        this._configuration = Nconf.get("service");
    }

    public set(key: string, value: any) {
        Nconf.set("service:" + key, value);
        this._configuration = Nconf.get("service");
    }

    public save() {
        console.log("Save", this._namespaces);
        Fs.writeFileSync(this._configPath, JSON.stringify({...this._namespaces ? this._namespaces : {}, service: this._configuration}, null, 4));
    }

    public get() {
        return this._configuration;
    }

    /**
     * 
     * @param key 
     * @param value 
     */
    public setCustom<T extends keyof N, U extends keyof N[T]>(namespace: T, key: U, value: N[T][U]) {
        if (!this._namespaces) {
            //@ts-ignore
            this._namespaces = {};
        }
        Nconf.set(namespace.toString() + ":" + key.toString(), value);
        //@ts-ignore
        this._namespaces[namespace] = Nconf.get(namespace);
    }

    public getCustom(namespace: string) {
        return Nconf.get(namespace);
    }


}