import type { IContext, IContextData } from "./Context.js";
import type { ISchema } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import SharedDocumentInstance from "../sharedDocument/SharedDocumentInstance.js";
import ContextSchema from "./ContextSchema.js";
import { getConfigurationValues } from "../../serverconfig/index.js";
import IndexProvider from "../utils/indexProvider/index.js";


export default class ContextDocument extends SharedDocumentInstance<IContext> {

    constructor(name: string) {
        super(name, new ContextSchema());
    }

    /**
     * Builds the system context data keys (_indexes, _config, _date, _generate)
     * to enrich a root context's data.
     */
    static buildSystemContextData(): IContextData {
        const indexes = IndexProvider.getAllIndexes();
        const config = getConfigurationValues() as Record<string, unknown>;

        const indexSchema: ISchema = {};
        for (const name of Object.keys(indexes)) {
            indexSchema[name] = {
                _hid: `Field__number__${name}`,
                type: "field",
                fieldType: "number",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name,
                label: name,
            };
        }

        const configSchema: ISchema = {};
        for (const key of Object.keys(config)) {
            configSchema[key] = {
                _hid: `Field__string__${key}`,
                type: "field",
                fieldType: "string",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: key,
                label: key,
            };
        }

        const indexValues: IValues = { _hid: "" };
        for (const [name, index] of Object.entries(indexes)) {
            indexValues[name] = index.value;
        }

        return {
            _indexes: {
                values: indexValues,
                schema: indexSchema,
            },
            _config: {
                values: { _hid: "" },
                schema: configSchema,
            },
            _date: {
                values: { _hid: "" },
                schema: {},
            },
            _generate: {
                values: { _hid: "" },
                schema: {},
            },
        };
    }

    /**
     * Sets the initial document. If root flag is set, system data is merged in.
     * Only accepts the document when data actually has content to avoid
     * premature initialization with an empty document.
     */
    public setInitialDocument(values: IContext) {
        if (!values.data || typeof values.data !== "object") {
            return;
        }

        // Non-root contexts with empty data are skipped to avoid premature init
        if (!values.root && Object.keys(values.data).length === 0) {
            return;
        }

        if (values.root) {
            values = {
                ...values,
                data: {
                    ...ContextDocument.buildSystemContextData(),
                    ...values.data,
                },
            };
        }

        super.setInitialDocument(values);
    }
}
