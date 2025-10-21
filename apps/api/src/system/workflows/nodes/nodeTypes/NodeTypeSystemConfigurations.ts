import SystemConfigurationService from "../../../configurations/SystemConfigurationService.js";


export function nodeTypeMetaSystemConfiguration () {
    const sysConf = SystemConfigurationService.getInstance();

    // Title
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