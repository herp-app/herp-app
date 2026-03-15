import { IFieldString } from "../src/system/fields/fields/FieldString";
import { faker as Faker } from "@faker-js/faker";
import HerpId from "../src/system/utils/idProvider/IdProvider";
import { IEntity } from "../src/system/entities/Entity";
import ReferenceValue from "../src/system/fields/fields/ReferenceValue";
import { IFieldBoolean } from "../src/system/fields/fields/FieldBoolean";
import { IFieldNumber } from "../src/system/fields/fields/FieldNumber";
import { IFieldMultiple } from "../src/system/fields/fields/FieldMultiple";
import { IFields } from "../src/system/fields/fields";
import { IMenu } from "../src/system/menu/Menu";
import { IFieldBlock } from "../src/system/fields/fields/FieldBlock";
import { IMicroservice } from "../src/system/microservices/Microservice";
import { IForm } from "../src/system/forms/Form";
import SystemConfigurationService from "../src/system/configurations/SystemConfigurationService";
import { ILayout } from "../src/system/layout/Layout";
import { ILayout2 } from "../src/system/layout2/Layout2";
import { IView } from "../src/system/views/View";
import { IWorkflow } from "../src/system/workflows/Workflow";
import { INodeConfiguration } from "../src/system/workflows/nodes/nodeConfiguration/NodeConfiguration";
import { ILayoutEmbedded } from "../src/system/layout/embedded/LayoutEmbedded";
import { IFieldWidget } from "../src/system/fieldWidgets/FieldWidget";
import { IDisplay } from "../src/system/displays/Display";
import { IFieldEnumeration } from "../src/system/fields/fields/FieldEnumeration";
import { IPersona } from "../src/system/personas/Persona";
import { IFieldReference } from "../src/system/fields/fields/FieldReference";
import { IFieldDocument } from "../src/system/fields/fields/FieldDocument";
import { IBundle } from "../src/system/bundles/Bundle";
const nameFaker = () => {
    const firstWord = Faker.person.jobArea();
    const secondWord = Faker.lorem.word();
    const randomNumber = Faker.number.int().toString();
    const name = firstWord + secondWord + randomNumber;
    return name.toLowerCase();
};
const ConfigurationGenerator = {
    bundles: {
        bundle: (options = {}) => ({
            _hid: new HerpId("Bundle").toString(),
            type: "bundle",
            label: Faker.lorem.word(),
            name: options.name ? options.name : nameFaker(),
            description: Faker.lorem.sentences(3),
        }),
    },
    fields: {
        fieldString: () => ({
            _hid: new HerpId("Field__string").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
        }),
        fieldBoolean: () => ({
            _hid: new HerpId("Field__boolean").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
        }),
        fieldNumber: () => ({
            _hid: new HerpId("Field__number").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
        }),
        fieldMultiple: (items) => ({
            _hid: new HerpId("Field__multiple").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
            items,
        }),
        fieldDocument: (fields) => ({
            _hid: new HerpId("Field__document").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "document",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
            fields,
        }),
        fieldReference: (reference) => ({
            _hid: new HerpId("Field__reference").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
            reference,
        }),
        fieldBlock: (fields) => ({
            _hid: new HerpId("Field__block").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "block",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
            fields,
        }),
        fieldEnumeration: (items) => ({
            _hid: new HerpId("Field__string").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            type: "field",
            name: nameFaker(),
            label: Faker.lorem.word(),
            items: items ? items : {
                one: "One",
                two: "Two",
                three: "Three",
            },
        }),
    },
    fieldWidgets: {
        stringMultiline: (forField) => ({
            _hid: new HerpId("FieldWidget").toString(),
            type: "fieldWidget",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: nameFaker(),
            label: Faker.lorem.word(),
            widgetType: "FieldWidgetType.61b9e2a62bc24cb4aa9440e7",
            forField,
            configuration: {},
        }),
    },
    entities: {
        entity: (options = {}) => {
            const { fields, name } = options;
            const numberOfFields = options.numberOfFields !== undefined ? options.numberOfFields : 1;
            let entity = {
                _hid: new HerpId("Entity").toString(),
                type: "entity",
                bundle: options.bundle ? options.bundle : "Bundle.60225c7f7b6d3248e45a5f00",
                label: Faker.lorem.word(),
                name: name ? name : nameFaker(),
                fields: {
                    // add system fields
                    createdAt: new ReferenceValue("Field__date.6075958f7f15687dd627c75e"),
                    createdBy: new ReferenceValue("Field__reference.6075957b7867c07d94d7c841"),
                    deleted: new ReferenceValue("Field__boolean.60758af6c22ee9738dd0898f"),
                    updatedAt: new ReferenceValue("Field__date.60759a42b274fe83b67b6671"),
                    updatedBy: new ReferenceValue("Field__reference.607599f7fab2fd835017bd59"),
                }
            };
            if (numberOfFields) {
                for (let i = 0; i < numberOfFields; i++) {
                    const field = ConfigurationGenerator.fields.fieldString();
                    const fieldReference = new ReferenceValue(field._hid);
                    fieldReference.setPopulatedDataRaw(field);
                    entity.fields[Faker.lorem.word().toLowerCase()] = fieldReference;
                }
            }
            if (fields) {
                for (const field of fields) {
                    const fieldReference = new ReferenceValue(field._hid);
                    fieldReference.setPopulatedDataRaw(field);
                    entity.fields[field.name] = fieldReference;
                }
            }
            return entity;
        },
    },
    personas: {
        persona: (primaryMenu) => ({
            _hid: new HerpId("Persona").toString(),
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: Faker.lorem.word(),
            name: nameFaker(),
            primaryMenu,
            color: "primary",
            icon: "home",
        })
    },
    menus: {
        menu: (reference, options) => ({
            _hid: new HerpId("Menu").toString(),
            type: "menu",
            bundle: options.bundle ? options.bundle : "Bundle.60225c7f7b6d3248e45a5f00",
            label: Faker.lorem.word(),
            name: options.name ? options.name : nameFaker(),
            action: {
                link: reference,
            },
        })
    },
    microservices: {
        microservice: () => ({
            _hid: new HerpId("Microservice").toString(),
            label: Faker.lorem.word(),
            name: nameFaker(),
            type: 'microservice',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: 'http://127.0.0.1:9001',
            port: 9001,
            version: Faker.number.float(5) + "." + Faker.number.float(15) + "." + Faker.number.float(15),
            endpoints: [],
        })
    },
    layouts: {
        oneColumn: () => ({
            _hid: new HerpId("Layout").toString(),
            label: "Layout One Column",
            name: "one_column",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            rows: [
                {
                    columns: [
                        { size: 12, content: { region: { name: "region" } } },
                    ]
                }
            ]
        }),
        threeColumns: () => ({
            _hid: new HerpId("Layout").toString(),
            label: "Layout three Columns",
            name: "three_columns",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            rows: [
                {
                    columns: [
                        { size: 4, content: { region: { name: "column1" } } },
                        { size: 4, content: { region: { name: "column2" } } },
                        { size: 4, content: { region: { name: "column3" } } },
                    ]
                }
            ]
        }),
        bricked: () => ({
            _hid: new HerpId("Layout").toString(),
            label: "Layout Bricked",
            name: "bricked",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            rows: [
                {
                    columns: [
                        { size: 12, content: { region: { name: "top" } } },
                    ]
                },
                {
                    columns: [
                        { size: 4, content: { region: { name: "column1" } } },
                        { size: 4, content: { region: { name: "column2" } } },
                        { size: 4, content: { region: { name: "column3" } } },
                    ]
                },
                {
                    columns: [
                        { size: 12, content: { region: { name: "middle" } } },
                    ]
                },
                {
                    columns: [
                        { size: 4, content: { region: { name: "column1" } } },
                        { size: 4, content: { region: { name: "column2" } } },
                        { size: 4, content: { region: { name: "column3" } } },
                    ]
                },
                {
                    columns: [
                        { size: 12, content: { region: { name: "bottom" } } },
                    ]
                },
            ]
        }),
        embedded: () => ({
            _hid: new HerpId("Layout").toString(),
            label: Faker.lorem.word(),
            name: nameFaker(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            type: "layoutEmbedded",
            embeddedType: {
                custom: {
                    url: Faker.internet.url(),
                }
            }
        }),
    },
    layouts2: {
        oneColumn: () => ({
            _hid: new HerpId("Layout2").toString(),
            label: "Layout2 One Column",
            name: "one_column",
            type: "layout2",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            root: {
                id: "root-region",
                layout: "stack",
                gap: "md",
                elements: [
                    { slot: { id: "slot-main" } },
                ],
            },
        }),
        twoColumns: () => ({
            _hid: new HerpId("Layout2").toString(),
            label: "Layout2 Two Columns",
            name: "two_columns",
            type: "layout2",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            root: {
                id: "root-region",
                layout: "grid",
                columns: [{ span: 6 }, { span: 6 }],
                gap: "sm",
                elements: [
                    { slot: { id: "slot-left" } },
                    { slot: { id: "slot-right" } },
                ],
            },
        }),
        nested: () => ({
            _hid: new HerpId("Layout2").toString(),
            label: "Layout2 Nested",
            name: "nested",
            type: "layout2",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            root: {
                id: "root-region",
                layout: "stack",
                gap: "md",
                elements: [
                    { slot: { id: "slot-top" } },
                    {
                        region: {
                            id: "region-columns",
                            layout: "grid",
                            columns: [{ span: 6 }, { span: 6 }],
                            gap: "sm",
                            elements: [
                                { slot: { id: "slot-left" } },
                                { slot: { id: "slot-right" } },
                            ],
                        },
                    },
                    {
                        tabs: {
                            id: "tabs-main",
                            props: {
                                defaultTab: "tab-contact",
                                tabs: [
                                    {
                                        id: "tab-contact",
                                        label: "Kontakt",
                                        region: {
                                            id: "region-contact",
                                            layout: "stack",
                                            gap: "sm",
                                            elements: [
                                                { slot: { id: "slot-email" } },
                                                { slot: { id: "slot-phone" } },
                                            ],
                                        },
                                    },
                                    {
                                        id: "tab-address",
                                        label: "Adresse",
                                        region: {
                                            id: "region-address",
                                            layout: "stack",
                                            gap: "sm",
                                            elements: [
                                                {
                                                    collapse: {
                                                        id: "collapse-notes",
                                                        props: {
                                                            title: "Notizen",
                                                            defaultOpen: false,
                                                            region: {
                                                                id: "region-notes",
                                                                layout: "stack",
                                                                gap: "sm",
                                                                elements: [
                                                                    { slot: { id: "slot-notes" } },
                                                                ],
                                                            },
                                                        },
                                                    },
                                                },
                                            ],
                                        },
                                    },
                                ],
                            },
                        },
                    },
                ],
            },
        }),
    },
    forms: {
        user: () => ({
            _hid: new HerpId("Form").toString(),
            type: "form",
            name: "user_form",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "User Account",
            entity: SystemConfigurationService.getInstance().getHid("entity", "system", "users"),
            layouts: [],
        })
    },
    displays: {
        user: (options) => ({
            _hid: new HerpId("Display").toString(),
            type: "display",
            name: "user_display",
            bundle: options?.bundle ? options.bundle : "Bundle.60225c7f7b6d3248e45a5f00",
            label: "User Account",
            entity: SystemConfigurationService.getInstance().getHid("entity", "system", "users"),
        })
    },
    views: {
        userTable: () => ({
            _hid: new HerpId("View").toString(),
            type: "view",
            name: "user_table",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "List of Users",
            entity: new ReferenceValue(SystemConfigurationService.getInstance().getHid("entity", "system", "users")),
            viewType: {
                table: {
                    columns: [
                        {
                            sortable: true,
                            field: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "userEmail")),
                        },
                        {
                            sortable: true,
                            field: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "userLanguage")),
                        },
                        {
                            sortable: false,
                            field: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "userRoles")),
                        },
                    ]
                }
            }
        })
    },
    workflows: {
        debugOnUpdate: (options) => {
            const node1Id = new HerpId("NodeConfiguration").toString();
            const node2Id = new HerpId("NodeConfiguration").toString();
            const node1 = {
                _hid: node1Id,
                id: node1Id,
                positionAbsolute: { x: 0, y: 0 },
                type: "trigger",
                data: {
                    nodeReference: new ReferenceValue("nodeTypeMeta.60bd8989fbb09614608860b6"),
                    configurationData: {
                        entity: options?.entity ? options.entity : "Entity.60225caf44a0b4492923d4f3",
                    },
                },
                from: [],
                to: [
                    {
                        source: "content",
                        destination: "data",
                        address: new ReferenceValue(node2Id),
                    }
                ],
                name: "trigger",
            };
            const node2 = {
                _hid: node2Id,
                id: node2Id,
                positionAbsolute: { x: 0, y: 0 },
                type: "output",
                data: {
                    nodeReference: new ReferenceValue("nodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                    configurationData: {
                        verbose: false,
                    },
                },
                from: [
                    {
                        source: "content",
                        destination: "data",
                        address: new ReferenceValue(node1Id),
                    }
                ],
                to: [],
                name: "logger",
            };
            return {
                _hid: new HerpId("Workflow").toString(),
                type: "workflow",
                name: "debugWorkflow" + nameFaker(),
                bundle: options?.bundle ? options.bundle : "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Debug Workflow",
                scope: [
                    node1,
                    node2,
                ]
            };
        },
    }
};
export default ConfigurationGenerator;
//# sourceMappingURL=ConfigurationGenerator.js.map