import type { IService } from "../interfaces/interfaces.js";
import FirebirdAdapter from "./FirebirdAdapter.js";
import Adapter from "./Adapter.js";
import HerpService from "herp-service";
import type { IConfiguration } from "../index.js";

export default function adapterFactory(service: IService, herp: HerpService<IConfiguration>) {
    switch (service.adapter) {
        case "firebird":
            return new FirebirdAdapter(herp, service);
        default:
            return new Adapter(herp, service);
    }
}