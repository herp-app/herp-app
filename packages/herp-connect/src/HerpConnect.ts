import HerpRestApi from "./api/HerpRestApi.js";
import HerpContent from "./HerpContent.js";
import HerpWebsocketApi from "./api/HerpWebsocketApi.js";
import HerpFormCollaboration from "./HerpFormCollaboration.js";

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

    private _websocket: HerpWebsocketApi;
    get websocket() {
        return this._websocket;
    }

    private _content: HerpContent;
    get content() {
        return this._content;
    }

    private _formCollaboration: HerpFormCollaboration;
    get formCollaboration() {
        return this._formCollaboration;
    }




    /**
     * 
     * @param connectionDetails 
     */
    constructor(connectionDetails: ConnectionDetails) {
        this._config = connectionDetails;
        this._rest = new HerpRestApi(this._config);
        this._websocket = new HerpWebsocketApi(this._config);
        this._content = new HerpContent(this);
        this._formCollaboration = new HerpFormCollaboration(this);
    }


 


}