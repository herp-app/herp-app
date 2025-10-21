
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

export default function filterSystemConfiguration () {
    const sysConf = SystemConfigurationService.getInstance();
    
    // A Layout Field - can be used everywhere a layout is needed
    sysConf.setSystemRelevantConfiguration({
        configuration: {
            _hid: "FieldWidget.624bed69bc690b5417e69724",
            type: "fieldWidget",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "filterWidget",
            label: "Filter Widget",
            widgetType: "FieldWidgetType.624beae471fce5a2835ae342",
        },
        protectedFields: [
            "forField",
            "name",
            "widgetType",
        ],
    });

    sysConf.setSystemRelevantConfiguration({
        configuration: {
            _hid: "FieldWidget.62611ca7b3c622e42344ce8b",
            type: "fieldWidget",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "filterRowWidget",
            label: "Filter Row Widget",
            widgetType: "FieldWidgetType.6261197e2f798eafbac4d1d1",
            configuration: {
                sortable: false,
            }
        },
        protectedFields: [
            "forField",
            "name",
            "widgetType",
        ],
    });
    
}
