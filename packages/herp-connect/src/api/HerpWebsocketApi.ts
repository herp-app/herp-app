import { ConnectionDetails } from "../HerpConnect.js";
import * as Crypto from "node:crypto";
import { Manager, Socket } from "socket.io-client";


export default class HerpWebsocketApi {

    private _config: ConnectionDetails;
    private _uri: string;
    private _manager: Manager;

    /**
     * 
     * @param connectionDetails 
     */
    constructor(connectionDetails: ConnectionDetails) {
        this._config = connectionDetails;
        this._uri = `${connectionDetails.host}:${connectionDetails.port}${connectionDetails.routePrefix ? connectionDetails.routePrefix : ""}`;

        this._manager  = new Manager(this._uri, {
            reconnectionDelayMax: 10000,
            transports: ["websocket"],
        });
    }


    /**
     * Creates an api signature string to get authentication on rest and socket connections
     * @param method 
     * @param namespace 
     * @returns 
     */
    private _apiSignature(namespace: string): string {
        // Form the signing string from the request data
        const signingString = `(request-target): ${namespace}\n`;
        
        // Generate a signature using the same method the client would use
        const hmac = Crypto.createHmac('sha256', this._config.apiSecret);
        hmac.update(signingString);
        const signature = hmac.digest('base64');

        return `Signature keyId="${this._config.apiKey}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
    }


    public connect(namespaceName: string): Socket {

        const socket = this._manager.socket(namespaceName, {
             auth: {
                signature: this._apiSignature(namespaceName),   
            }
        });

        const socketAny = socket as any;
        if (!socketAny.__herpDiagnosticsInstalled) {
            socketAny.__herpDiagnosticsInstalled = true;

            socket.on("connect_error", (err: any) => {
                console.error(`[herp-connect] connect_error on namespace "${namespaceName}"`, {
                    message: err?.message,
                    description: err?.description,
                    context: err?.context,
                    data: err?.data,
                });
            });

            socket.on("error", (err: any) => {
                console.error(`[herp-connect] socket error on namespace "${namespaceName}"`, err);
            });

            socket.on("disconnect", (reason: string, details: any) => {
                // console.warn(`[herp-connect] disconnected from namespace "${namespaceName}"`, {
                //     reason,
                //     details,
                // });
            });
        }

        if (!socket.connected) {
            socket.connect();
        }

        return socket;
    }
}