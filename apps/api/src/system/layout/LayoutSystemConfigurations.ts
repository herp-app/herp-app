import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IFieldNumber } from "../fields/fields/FieldNumber.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldReferenceMultiple } from "../fields/fields/FieldReferenceMultiple.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import type { ILayout } from "./Layout.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import fields from "../fields/fields/index.js";


export default function layoutSystemConfiguration () {
    const sysConf = SystemConfigurationService.getInstance();

    // A Element Field to reference all elements that can be displayed 
    const element: IFieldReferenceMultiple = {
            _hid: "Field__referenceMultiple.608297ce48c577cbe7afae02",
            type: "field",
            fieldType: "referenceMultiple",
            name: "element",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Element",
            references: [
                ...fields.map(instance => ({type: "Field__" + instance.fieldType})),
                {type: "LayoutEmbedded"},
            ],
        };
    
    // A Layout Field - can be used everywhere a layout is needed
    sysConf.setSystemRelevantConfiguration({
        configuration: {
            _hid: "Field__multiple.6082804812af78c44dbad535",
            type: "field",
            fieldType: "multiple",
            name: "layouts",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Layouts",
            optional: true,
            items: {
                _hid: "Field__document.6082804812af78c44dbad535",
                type: "field",
                fieldType: "document",
                name: "layout",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Layout",
                fields: {
                    layout: {
                        _hid: "Field__reference.6082808c11ce97c4fb9be0bd",
                        type: "field",
                        fieldType: "reference",
                        name: "layout",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Layout to use",
                        reference: {
                            type: "Layout",
                        }
                    } as IFieldReference,
                    for: {
                        ...element,
                        optional: true,
                    },
                    elements: {
                        _hid: "Field__multiple.608280a576cf9ac510a5b035",
                        type: "field",
                        fieldType: "multiple",
                        name: "elements",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Elements",
                        items: {
                            _hid: "Field__document.60829771a878a1cbb36ca6ad",
                            type: "field",
                            fieldType: "document",
                            name: "element",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            label: "Element",
                            fields: {
                                element,
                                widget: {
                                    _hid: "Field__reference.62790e22e7ffee6d02573da1",
                                    type: "field",
                                    fieldType: "reference",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "widget",
                                    label: "Widget",
                                    optional: true,
                                    reference: {
                                        type: "FieldWidget"
                                    }
                                },
                                region: {
                                    _hid: "Field__string.60829abf19f668ccd1233d34",
                                    type: "field",
                                    fieldType: "string",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "region",
                                    label: "Region",
                                } as IFieldString,
                                size: {
                                    _hid: "Field__number.6283bb07511e459ed0e1884c",
                                    type: "field",
                                    fieldType: "number",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "size",
                                    label: "Size",
                                    optional: true,
                                    options: {
                                        max: 12,
                                        min: 1,
                                    }
                                } as IFieldNumber,
                            }
                        } as IFieldDocument,
                    } as IFieldMultiple
                }
            } as IFieldDocument,
        } as IFieldMultiple,
        protectedFields: [
            "fields",
        ],
    });
    
    // one column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.60866b7a6a08f4edbfecbce8",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "one_column",
            label: "One Column",
            rows: [
                {
                    columns: [
                        {
                            size: 12,
                            content: {
                                region: {
                                    name: "main",
                                }
                            }
                        }
                    ]
                }
            ]
        } as ILayout,
        protectedFields: [],
    });
    
    // Two column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.60866b7a6a08f4edbfecbd41",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "two_columns",
            label: "Two Columns",
            rows: [
                {
                    columns: [
                        {
                            size: 12,
                            content: {
                                region: {
                                    name: "top",
                                }
                            }
                        },
                    ]
                },
                {
                    columns: [
                        {
                            size: 6,
                            content: {
                                region: {
                                    name: "left",
                                }
                            }
                        },
                        {
                            size: 6,
                            content: {
                                region: {
                                    name: "right",
                                }
                            }
                        },
                    ]
                },
                {
                    columns: [
                        {
                            size: 12,
                            content: {
                                region: {
                                    name: "bottom",
                                }
                            }
                        },
                    ]
                },
            ]
        } as ILayout,
        protectedFields: [],
    });
    
    // Three column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.60866b7a6a08f4edbfecbd62",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "three_columns",
            label: "Three Columns",
            rows: [
                {
                    columns: [
                        {
                            size: 12,
                            content: {
                                region: {
                                    name: "top",
                                }
                            }
                        },
                    ]
                },
                {
                    columns: [
                        {
                            size: 4,
                            content: {
                                region: {
                                    name: "left",
                                }
                            }
                        },
                        {
                            size: 4,
                            content: {
                                region: {
                                    name: "middle",
                                }
                            }
                        },
                        {
                            size: 4,
                            content: {
                                region: {
                                    name: "right",
                                }
                            }
                        },
                    ]
                },
                {
                    columns: [
                        {
                            size: 12,
                            content: {
                                region: {
                                    name: "bottom",
                                }
                            }
                        },
                    ]
                },
            ]
        } as ILayout,
        protectedFields: [],
    });
}
