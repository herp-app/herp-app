import { IService } from "../interfaces/interfaces";
import FirebirdAdapter from "./FirebirdAdapter";
import Adapter from "./Adapter";
import HerpService from "herp-service";
import { IConfiguration } from "..";

export default function adapterFactory(service: IService, herp: HerpService<IConfiguration>) {
    switch (service.adapter) {
        case "firebird":
            return new FirebirdAdapter(herp, service);
        default:
            return new Adapter(herp, service);
    }
}