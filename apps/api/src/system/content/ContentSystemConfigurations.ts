import { RECORD_META_FIELDS } from "herp-types";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * @file The record meta system fields of every content record (created / updated, date and user).
 * Hid, name and label come from herp-types `RECORD_META_FIELDS`, shared with the web.
 */

export default function contentSystemConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    // CreatedBy
    sysConf.setConfiguration({
        configuration: {
            _hid: RECORD_META_FIELDS.createdBy._hid,
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: RECORD_META_FIELDS.createdBy.name,
            fieldType: "reference",
            label: RECORD_META_FIELDS.createdBy.label,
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
            _hid: RECORD_META_FIELDS.createdAt._hid,
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: RECORD_META_FIELDS.createdAt.name,
            fieldType: "date",
            label: RECORD_META_FIELDS.createdAt.label,
            options: {
                disabled: true,
            },
        },
        protectedFields: [],
    });

    // UpdatedBy
    sysConf.setConfiguration({
        configuration: {
            _hid: RECORD_META_FIELDS.updatedBy._hid,
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: RECORD_META_FIELDS.updatedBy.name,
            fieldType: "reference",
            label: RECORD_META_FIELDS.updatedBy.label,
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
            _hid: RECORD_META_FIELDS.updatedAt._hid,
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: RECORD_META_FIELDS.updatedAt.name,
            fieldType: "date",
            label: RECORD_META_FIELDS.updatedAt.label,
            options: {
                disabled: true,
            }
        },
        protectedFields: [],
    });

}