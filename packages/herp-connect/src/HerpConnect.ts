import HerpRestApi from "./HerpRestApi.js";
import HerpContent from "./HerpContent.js";

export interface ConnectionDetails {
    host: string;
    port: number;
    routePrefix?: string;
    apiKey: string;
    apiSecret: string;
}


export default class HerpConnect {

    private _config: ConnectionDetails;
    get config() {
        return this._config;
    }
    set config(config: Partial<ConnectionDetails>) {
        this._config = {
            ...this._config,
            ...config,
        }
    }
    
    private _rest: HerpRestApi;
    get rest() {
        return this._rest;
    }

    private _content: HerpContent;
    get content() {
        return this._content;
    }




    /**
     * 
     * @param connectionDetails 
     */
    constructor(connectionDetails: ConnectionDetails) {
        this._config = connectionDetails;
        this._rest = new HerpRestApi(this._config);
        this._content = new HerpContent(this);
    }


 


}