import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

export default function contentSystemConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    // CreatedBy
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__reference.6075957b7867c07d94d7c841",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "createdBy",
            fieldType: "reference",
            label: "Created by",
            reference: {
                type: "Content__system__users"
            },
            options: {
                disabled: true,
            },
        },
        protectedFields: [],
    });

    // CreatedAt
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__date.6075958f7f15687dd627c75e",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "createdAt",
            fieldType: "date",
            label: "Created at",
            options: {
                disabled: true,
            },
        },
        protectedFields: [],
    });

    // UpdatedBy
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__reference.607599f7fab2fd835017bd59",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "updatedBy",
            fieldType: "reference",
            label: "Updated by",
            reference: {
                type: "Content__system__users"
            },
            options: {
                disabled: true,
            }
        },
        protectedFields: [],
    });

    // UpdatedAt
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__date.60759a42b274fe83b67b6671",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "updatedAt",
            fieldType: "date",
            label: "Updated at",
            options: {
                disabled: true,
            }
        },
        protectedFields: [],
    });

}