import type { ISchema } from "herp-types";
import generateTemporaryHid from "../../utils/generateTemporaryHid";

export function getMenuActionSchema(): ISchema {
    const menuLinkAction: ISchema = {
        type: {
            _hid: generateTemporaryHid("Field__string"),
            type: 'field',
            fieldType: 'string',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'type',
            label: 'Type',
        },
        bundle: {
            _hid: generateTemporaryHid("Field__string"),
            type: 'field',
            fieldType: 'string',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'bundle',
            label: 'Bundle ID',
        },
        name: {
            _hid: generateTemporaryHid("Field__string"),
            type: 'field',
            fieldType: 'string',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'name',
            label: 'Name',
        },
    };
    return {
        _hid: {
            _hid: generateTemporaryHid("Field__hid"),
            type: 'field',
            fieldType: 'string',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'hid',
            label: 'hERP ID',
        },
        link: {
            _hid: generateTemporaryHid("Field__document"),
            type: 'field',
            fieldType: 'document',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'link',
            label: 'Link',
            optional: true,
            fields: menuLinkAction,
        },
        edit: {
            _hid: generateTemporaryHid("Field__document"),
            type: 'field',
            fieldType: 'document',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'edit',
            label: 'Edit',
            optional: true,
            fields: menuLinkAction,
        },
        delete: {
            _hid: generateTemporaryHid("Field__boolean"),
            type: 'field',
            fieldType: 'boolean',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'delete',
            label: 'Delete',
        },
        display: {
            _hid: generateTemporaryHid("Field__document"),
            type: 'field',
            fieldType: 'document',
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: 'display',
            label: 'Display',
            optional: true,
            fields: menuLinkAction,
        }

    }
};