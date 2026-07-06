import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * System fields required by the microservice module. `inputOutputSchema` backs
 * the input/output schema declarations of `node` endpoints (service-provided
 * workflow node types) in MicroserviceSchema.
 */
export function microserviceSystemConfiguration () {
    const sysConf = SystemConfigurationService.getInstance();

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__schema.61923ef5c788498baa0943a2",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "schema",
            name: "inputOutputSchema",
            label: "Input/Output Schema",
            optional: true,
        },
        protectedFields: []
    });
}
