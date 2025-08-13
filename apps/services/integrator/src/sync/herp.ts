import { IValues } from "../../../../../packages/herp-types/src/general";
import { ISyncTable } from "../interfaces/interfaces";
import HerpService from "herp-service";

export default {
    updateOrCreate: async (service: HerpService, table: ISyncTable, data: {[keys: string]: unknown}): Promise<IValues | undefined> => {
        if (!table.sync.toHerp) {
            return;
        }
        const toHerp = table.sync.toHerp;

        const [bundle, entity] = table.entity.split("__");

        if (!data[toHerp.keys.herp]) {
            return;
        }

        const results = await service.connector.content.list( bundle, entity, {filter: JSON.stringify({fields: {[toHerp.keys.herp]: { $eq: data[toHerp.keys.herp]}}})});


        // Update Content
        if (results.data.length > 0) {
            const content = results.data[0];
            content.values = data;
            await content.save();

            return content.values;
        }

        // Create Content
        if (results.data.length === 0) {
            
            const result = await service.connector.content.create(bundle, entity, {
                ...toHerp.defaultData ? toHerp.defaultData : {},
                ...data,
            });

            return result.values;
        }
    },
}