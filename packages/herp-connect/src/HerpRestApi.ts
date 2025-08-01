import { ConnectionDetails } from "./HerpConnect";
import axios, { AxiosRequestConfig } from "axios";
import Crypto from "crypto";
import { RestApiQueryString } from "herp-types";

type RestOptions = {
    authentication?: boolean;
}

export default class HerpRestApi {

    private _config: ConnectionDetails;
    private _uri: string;

    /**
     * 
     * @param connectionDetails 
     */
    constructor(connectionDetails: ConnectionDetails) {
        this._config = connectionDetails;
        this._uri = `${connectionDetails.host}:${connectionDetails.port}${connectionDetails.routePrefix ? connectionDetails.routePrefix : ""}`
    }


    /**
     * Creates an api signature string to get authentication on rest and socket connections
     * @param method 
     * @param path 
     * @returns 
     */
    private _apiSignature(method: "get" | "post" | "put" | "delete", path: string): string {
        // Form the signing string from the request data
        const signingString = `(request-target): ${method} ${path}\nhost: ${this._config.host.replace("http://", "").replace("https://", "") + ":" + this._config.port}`;
        
        // Generate a signature using the same method the client would use
        const hmac = Crypto.createHmac('sha256', this._config.apiSecret);
        hmac.update(signingString);
        const signature = hmac.digest('base64');

        return `Signature keyId="${this._config.apiKey}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
    }

    private _toQueryString(params: RestApiQueryString): string {
        let parameters: string[] = [];
        if (params?.populate) {
            parameters = [...parameters, ...Array.isArray(params.populate) ? params.populate.map(p => "populate=" + p) : ["populate=" + params.populate]];
        }
        if (params?.limit) {
            parameters.push("limit=" + params.limit);
        }
        if (params?.skip) {
            parameters.push("skip=" + params.skip);
        }
        if (params?.sort) {
            parameters.push("sort=" + params.sort);
        }
        if (params?.filter) {
            parameters.push("filter=" + params.filter);
        }
        if (params?.populateLevel) {
            parameters.push("populateByLevel=" + params.populateLevel);
        }

        const pathWithParams = (parameters.length > 0 ? "?" + parameters.join("&") : "");

        return pathWithParams;
    }

    private _encodeUri(path: string): string {
        return path.replace(/"/g, "%22");
    }


    /**
     * Generic get method to fetch any endpoint
     */
    public async get<T>(path: string, params?: RestApiQueryString) {
        const queryString = this._toQueryString(params ?? {});
        const result = await axios.get<T>(this._uri + path + queryString, {
            headers: {
                Authorization: this._apiSignature("get", this._config.routePrefix + path + this._encodeUri(queryString)),
            },
        });
        return result;
    }

    public async post<T>(path: string, content: any, options?: RestOptions) {
        const result = await axios.post<T>(this._uri + path, content, {
            headers: {
                Authorization: options?.authentication === false ? this._apiSignature("post", this._config.routePrefix + path)  : "",
            }
        });

        return result;
    }

    public async put<T>(path: string, content: any) {
        const result = await axios.put<T>(this._uri + path, content, {
            headers: {
                Authorization: this._apiSignature("put", this._config.routePrefix + path),
            }
        });

        return result;
    }

    public async delete<T>(path: string) {
        const result = await axios.delete<T>(this._uri + path, {
            headers: {
                Authorization: this._apiSignature("delete", this._config.routePrefix + path),
            }
        });

        return result;
    }
}