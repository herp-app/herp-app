import type { IService } from "../interfaces/interfaces.js";
import Adapter from "./Adapter.js";
import FirebirdAdapter from "./FirebirdAdapter.js";
import CsvAdapter from "./CsvAdapter.js";
import InMemoryAdapter from "./InMemoryAdapter.js";

/**
 * Build an Adapter instance from a yml `services[]` config entry.
 * Throws on unknown adapters so misconfigurations fail loud at boot.
 */
export default function adapterFactory(service: IService): Adapter {
    switch (service.adapter) {
        case "firebird":
            return new FirebirdAdapter(service);
        case "csv":
            return new CsvAdapter(service);
        case "inMemory":
            return new InMemoryAdapter(service);
        default:
            throw new Error(`Unknown adapter type: ${(service as any).adapter}`);
    }
}
