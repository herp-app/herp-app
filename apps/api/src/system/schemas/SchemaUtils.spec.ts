import { jest } from '@jest/globals';
import Schema from "./Schema.js";
import SchemaStarter from "./SchemaStarter.js";
import { eachFieldDeep, eachFieldValueDeep, getFieldByPath, partialSchema } from "./SchemaUtils.js";
import Joi from "joi";
import FieldBlock from "../fields/fields/FieldBlock.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldBoolean from "../fields/fields/FieldBoolean.js";

describe("Test Schema Utils", () => {

    describe("Tests for eachFieldDeep", () => {

        it("should run through each field of a Schema", () => {
            const schema = new Schema("BaseCollection").load({
                text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                document: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document",
                    label: "Document",
                    fields: {
                        text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                        text2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text2"},
                    }
                },
                multiple: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple",
                    label: "Multiple",
                    items:  { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                },
                multipleDocument: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple",
                    label: "Multiple",
                    items:  {
                        type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document",
                        label: "Document",
                        fields: {
                            text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                            text2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text2"},
                        }
                    }
                }
            });

            const adjusterMock = jest.fn();
    
            eachFieldDeep(schema, adjusterMock);

            expect(adjusterMock.mock.calls[0][0]).toEqual(["_hid"]);
            expect(adjusterMock.mock.calls[1][0]).toEqual(["text"]);
            expect(adjusterMock.mock.calls[2][0]).toEqual(["document"]);
            expect(adjusterMock.mock.calls[3][0]).toEqual(["document", "text"]);
            expect(adjusterMock.mock.calls[4][0]).toEqual(["document", "text2"]);
            expect(adjusterMock.mock.calls[5][0]).toEqual(["multiple"]);
            expect(adjusterMock.mock.calls[6][0]).toEqual(["multipleDocument"]);
            expect(adjusterMock.mock.calls[7][0]).toEqual(["multipleDocument", "text"]);
            expect(adjusterMock.mock.calls[8][0]).toEqual(["multipleDocument", "text2"]);
        });      
        
        it ("should run through each field of a SchemaStarter", () => {
            const schema = new SchemaStarter("Field", Joi.object().keys({
                text: Joi.string().label("Text"),
                document: Joi.object().keys({
                    text: Joi.string().label("Text"),
                    text2: Joi.string().label("Text2"),
                }),
                multiple: Joi.array().items(
                    Joi.string().label("Text"),
                ),
                multipleDocument: Joi.array().items(
                    Joi.object().keys({
                        text: Joi.string().label("Text"),
                        text2: Joi.string().label("Text2"),
                    }),
                ),
            }));

            const adjusterMock = jest.fn();
    
            eachFieldDeep(schema, adjusterMock);

            expect(adjusterMock.mock.calls[0][0]).toEqual(["text"]);
            expect(adjusterMock.mock.calls[1][0]).toEqual(["document"]);
            expect(adjusterMock.mock.calls[2][0]).toEqual(["document", "text"]);
            expect(adjusterMock.mock.calls[3][0]).toEqual(["document", "text2"]);
            expect(adjusterMock.mock.calls[4][0]).toEqual(["multiple"]);
            expect(adjusterMock.mock.calls[5][0]).toEqual(["multipleDocument"]);
            expect(adjusterMock.mock.calls[6][0]).toEqual(["multipleDocument", "text"]);
            expect(adjusterMock.mock.calls[7][0]).toEqual(["multipleDocument", "text2"]);
        });
    });



    describe("Tests for eachFieldValueDeep", () => {
        it("should run through each field of a base collection", () => {
            const schema = new Schema("BaseCollection").load({
                text: { 
                    type: "field", 
                    name: "test", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "string", 
                    label: "Text"
                },
                document: {
                    type: "field", 
                    name: "test", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "document",
                    label: "Document",
                    fields: {
                        text: {
                             type: "field", 
                             name: "test", 
                             bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                             fieldType: "string", 
                             label: "Text"
                        },
                        text2: { 
                            type: "field", 
                            name: "test", 
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                            fieldType: "string", 
                            label: "Text2"
                        },
                    }
                },
                multiple: {
                    type: "field", 
                    name: "test", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "multiple",
                    label: "Multiple",
                    items:  { 
                        type: "field", 
                        name: "test", 
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                        fieldType: "string", 
                        label: "Text"
                    },
                },
                multipleDocument: {
                    type: "field", 
                    name: "test", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                     fieldType: "multiple",
                    label: "Multiple",
                    items:  {
                        type: "field", 
                        name: "test", 
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                        fieldType: "document",
                        label: "Document",
                        fields: {
                            text: { 
                                type: "field", 
                                name: "test", 
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                fieldType: "string",
                                 label: "Text"
                            },
                            text2: { 
                                type: "field", 
                                name: "test", 
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                fieldType: "string",
                                 label: "Text2"
                            },
                        }
                    }
                },
                reference: {
                    type: "field", 
                    name: "test", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "reference",
                    label: "Reference",
                    reference: {
                        type: "Content__system__users",
                    }
                },
                multipleReference: {
                    type: "field", 
                    name: "test", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "multiple",
                    label: "Multiple",
                    items:  {
                        type: "field", 
                        name: "test",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                        fieldType: "reference",
                        label: "Reference",
                        reference: {
                            type: "Content__system__users",
                        }
                    }
                },
            });

            const data = {
                _hid: "BaseCollection.603779d4ac18e1160e5cc373",
                text: "my text",
                document: {
                    text: "My sub document text",
                    text2: "My second sub document text",
                },
                multiple: ["first", "second", "third"],
                multipleDocument: [
                    {text: "first", text2: "firstSecond"},
                    {text: "second", text2: "secondSecond"},
                    {text: "third", text2: "thirdSecond"},
                ],
                reference: "Content__system__users.5e46457051e6aab371ec6667",
                multipleReference: [
                    "Content__system__users.5e46457051e6aab371ec6667",
                    "Content__system__users.5e46457051e6aab371ec6667",
                ]
            };

            const baseCollection = schema.build(data);

            const adjusterMock = jest.fn();
    
            eachFieldValueDeep(baseCollection, adjusterMock);

            expect(adjusterMock.mock.calls[0][0]).toEqual(["_hid"]);
            expect(adjusterMock.mock.calls[0][3]).toEqual(data._hid);
            
            expect(adjusterMock.mock.calls[1][0]).toEqual(["text"]);
            expect(adjusterMock.mock.calls[1][3]).toEqual(data.text);

            expect(adjusterMock.mock.calls[2][0]).toEqual(["document", "_hid"]);
            expect(adjusterMock.mock.calls[2][1]).toEqual("_hid");
            expect(adjusterMock.mock.calls[2][2].fieldType).toEqual("hid");

            expect(adjusterMock.mock.calls[3][0]).toEqual(["document", "text"]);
            expect(adjusterMock.mock.calls[3][1]).toEqual("text");
            expect(adjusterMock.mock.calls[3][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[3][3]).toEqual(data.document.text);

            expect(adjusterMock.mock.calls[4][0]).toEqual(["document", "text2"]);
            expect(adjusterMock.mock.calls[4][1]).toEqual("text2");
            expect(adjusterMock.mock.calls[4][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[4][3]).toEqual(data.document.text2);

            expect(adjusterMock.mock.calls[5][0]).toEqual(["multiple", "0"]);
            expect(adjusterMock.mock.calls[5][1]).toEqual("multiple");
            expect(adjusterMock.mock.calls[5][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[5][3]).toEqual(data.multiple[0]);

            expect(adjusterMock.mock.calls[6][0]).toEqual(["multiple", "1"]);
            expect(adjusterMock.mock.calls[6][1]).toEqual("multiple");
            expect(adjusterMock.mock.calls[6][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[6][3]).toEqual(data.multiple[1]);

            expect(adjusterMock.mock.calls[7][0]).toEqual(["multiple", "2"]);
            expect(adjusterMock.mock.calls[7][1]).toEqual("multiple");
            expect(adjusterMock.mock.calls[7][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[7][3]).toEqual(data.multiple[2]);

            expect(adjusterMock.mock.calls[8][0]).toEqual(["multipleDocument", "0", "_hid"]);
            expect(adjusterMock.mock.calls[8][1]).toEqual("_hid");
            expect(adjusterMock.mock.calls[8][2].fieldType).toEqual("hid");

            expect(adjusterMock.mock.calls[9][0]).toEqual(["multipleDocument", "0", "text"]);
            expect(adjusterMock.mock.calls[9][1]).toEqual("text");
            expect(adjusterMock.mock.calls[9][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[9][3]).toEqual(data.multipleDocument[0].text);

            expect(adjusterMock.mock.calls[10][0]).toEqual(["multipleDocument", "0", "text2"]);
            expect(adjusterMock.mock.calls[10][1]).toEqual("text2");
            expect(adjusterMock.mock.calls[10][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[10][3]).toEqual(data.multipleDocument[0].text2);

            expect(adjusterMock.mock.calls[11][0]).toEqual(["multipleDocument", "1", "_hid"]);
            expect(adjusterMock.mock.calls[11][1]).toEqual("_hid");
            expect(adjusterMock.mock.calls[11][2].fieldType).toEqual("hid");

            expect(adjusterMock.mock.calls[12][0]).toEqual(["multipleDocument", "1", "text"]);
            expect(adjusterMock.mock.calls[12][1]).toEqual("text");
            expect(adjusterMock.mock.calls[12][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[12][3]).toEqual(data.multipleDocument[1].text);

            expect(adjusterMock.mock.calls[13][0]).toEqual(["multipleDocument", "1", "text2"]);
            expect(adjusterMock.mock.calls[13][1]).toEqual("text2");
            expect(adjusterMock.mock.calls[13][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[13][3]).toEqual(data.multipleDocument[1].text2);

            expect(adjusterMock.mock.calls[14][0]).toEqual(["multipleDocument", "2", "_hid"]);
            expect(adjusterMock.mock.calls[14][1]).toEqual("_hid");
            expect(adjusterMock.mock.calls[14][2].fieldType).toEqual("hid");

            expect(adjusterMock.mock.calls[15][0]).toEqual(["multipleDocument", "2", "text"]);
            expect(adjusterMock.mock.calls[15][1]).toEqual("text");
            expect(adjusterMock.mock.calls[15][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[15][3]).toEqual(data.multipleDocument[2].text);

            expect(adjusterMock.mock.calls[16][0]).toEqual(["multipleDocument", "2", "text2"]);
            expect(adjusterMock.mock.calls[16][1]).toEqual("text2");
            expect(adjusterMock.mock.calls[16][2].fieldType).toEqual("string");
            expect(adjusterMock.mock.calls[16][3]).toEqual(data.multipleDocument[2].text2);
            
            expect(adjusterMock.mock.calls[17][0]).toEqual(["reference"]);
            expect(adjusterMock.mock.calls[17][1]).toEqual("reference");
            expect(adjusterMock.mock.calls[17][2].fieldType).toEqual("reference");
            expect(adjusterMock.mock.calls[17][3].toString()).toEqual(data.reference);
            
            expect(adjusterMock.mock.calls[18][0]).toEqual(["multipleReference", "0"]);
            expect(adjusterMock.mock.calls[18][1]).toEqual("multipleReference");
            expect(adjusterMock.mock.calls[18][2].fieldType).toEqual("reference");
            expect(adjusterMock.mock.calls[18][3].toString()).toEqual(data.multipleReference[0]);

            expect(adjusterMock.mock.calls[19][0]).toEqual(["multipleReference", "1"]);
            expect(adjusterMock.mock.calls[19][1]).toEqual("multipleReference");
            expect(adjusterMock.mock.calls[19][2].fieldType).toEqual("reference");
            expect(adjusterMock.mock.calls[19][3].toString()).toEqual(data.multipleReference[1]);


        });


        it("should run through each multiple nested multiple fields within document fields", () => {
            const schema = new Schema("BaseCollection").load({
                document: {
                    type: "field", 
                    name: "test", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "document",
                    label: "Document",
                    fields: {
                        multiple: {
                            type: "field", 
                            name: "m1", 
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                            fieldType: "multiple",
                            label: "Multiple",
                            items:  { 
                                type: "field", 
                                name: "m2", 
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                fieldType: "multiple",
                                label: "Multiple",
                                items:  { 
                                    type: "field", 
                                    name: "m3", 
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                    fieldType: "multiple",
                                    label: "Multiple",
                                    items: {
                                        type: "field", 
                                        name: "test", 
                                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                        fieldType: "document",
                                        label: "Document",
                                        fields: {
                                            text: {
                                                 type: "field", 
                                                 name: "test", 
                                                 bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                                 fieldType: "string", 
                                                 label: "Text"
                                            },
                                            text2: { 
                                                type: "field", 
                                                name: "test", 
                                                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                                fieldType: "string", 
                                                label: "Text2"
                                            },
                                        }
                                    },
                                },
                            },
                        },
                    }
                },
                
            });

            const data = {
                _hid: "BaseCollection.603779d4ac18e1160e5cc373",
                document: {
                    multiple: [
                        [
                            [
                                { text: "hi",  text2: "you"}
                            ],
                            [
                                { text: "hello",  text2: "you again"}
                            ],
                        ],
                    ],
                }
            };

            const baseCollection = schema.build(data);

            const adjusterMock = jest.fn();
    
            eachFieldValueDeep(baseCollection, adjusterMock);

            expect(adjusterMock.mock.calls[0][0]).toEqual(["_hid"]);
            expect(adjusterMock.mock.calls[0][3]).toEqual(data._hid);

            expect(adjusterMock.mock.calls[1][0]).toEqual(["document", "_hid"]);
            expect(adjusterMock.mock.calls[1][2]).toBeDefined();

            expect(adjusterMock.mock.calls[2][0]).toEqual(["document", "multiple", "0", "0", "0", "_hid"]);
            expect(adjusterMock.mock.calls[2][2]).toHaveProperty("fieldType");

            expect(adjusterMock.mock.calls[3][0]).toEqual(["document", "multiple", "0", "0", "0", "text"]);
            expect(adjusterMock.mock.calls[3][2]).toHaveProperty("fieldType");
            expect(adjusterMock.mock.calls[3][3]).toEqual("hi");

            expect(adjusterMock.mock.calls[4][0]).toEqual(["document", "multiple", "0", "0", "0", "text2"]);
            expect(adjusterMock.mock.calls[4][2]).toHaveProperty("fieldType");
            expect(adjusterMock.mock.calls[4][3]).toEqual("you");

            expect(adjusterMock.mock.calls[5][0]).toEqual(["document", "multiple", "0", "1", "0", "_hid"]);
            expect(adjusterMock.mock.calls[5][2]).toHaveProperty("fieldType");

            expect(adjusterMock.mock.calls[6][0]).toEqual(["document", "multiple", "0", "1", "0", "text"]);
            expect(adjusterMock.mock.calls[6][2]).toHaveProperty("fieldType");
            expect(adjusterMock.mock.calls[6][3]).toEqual("hello");

            expect(adjusterMock.mock.calls[7][0]).toEqual(["document", "multiple", "0", "1", "0", "text2"]);
            expect(adjusterMock.mock.calls[7][2]).toHaveProperty("fieldType");
            expect(adjusterMock.mock.calls[7][3]).toEqual("you again");

        });


        it("should run through each multiple nested multiple fields", () => {
            const schema = new Schema("BaseCollection").load({
                multiple: {
                    type: "field", 
                    name: "m1", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "multiple",
                    label: "Multiple",
                    items:  { 
                        type: "field", 
                        name: "m2", 
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                        fieldType: "multiple",
                        label: "Multiple",
                        items:  { 
                            type: "field", 
                            name: "m3", 
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                            fieldType: "multiple",
                            label: "Multiple",
                            items:  { 
                                type: "field", 
                                name: "end", 
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                                fieldType: "string", 
                                label: "Text"
                            },
                        },
                    },
                },
            });

            const data = {
                _hid: "BaseCollection.603779d4ac18e1160e5cc373",
                multiple: [
                    [
                        ["first first", "first second", "first third"],
                    ],
                    [
                        ["second first", "second second", "second third"],
                    ]
                ],
            };

            const baseCollection = schema.build(data);

            const adjusterMock = jest.fn();
    
            eachFieldValueDeep(baseCollection, adjusterMock);

            expect(adjusterMock.mock.calls[0][0]).toEqual(["_hid"]);
            expect(adjusterMock.mock.calls[0][3]).toEqual(data._hid);

            expect(adjusterMock.mock.calls[1][0]).toEqual(["multiple", "0", "0", "0"]);
            expect(adjusterMock.mock.calls[1][2]).toHaveProperty("fieldType");
            expect(adjusterMock.mock.calls[1][3]).toEqual("first first");

            expect(adjusterMock.mock.calls[2][0]).toEqual(["multiple", "0", "0", "1"]);
            expect(adjusterMock.mock.calls[2][2]).toBeDefined();
            expect(adjusterMock.mock.calls[2][3]).toEqual("first second");

            expect(adjusterMock.mock.calls[3][0]).toEqual(["multiple", "0", "0", "2"]);
            expect(adjusterMock.mock.calls[3][2]).toBeDefined();
            expect(adjusterMock.mock.calls[3][3]).toEqual("first third");

            expect(adjusterMock.mock.calls[4][0]).toEqual(["multiple", "1", "0", "0"]);
            expect(adjusterMock.mock.calls[4][2]).toBeDefined();
            expect(adjusterMock.mock.calls[4][3]).toEqual("second first");

            expect(adjusterMock.mock.calls[5][0]).toEqual(["multiple", "1", "0", "1"]);
            expect(adjusterMock.mock.calls[5][2]).toBeDefined();
            expect(adjusterMock.mock.calls[5][3]).toEqual("second second");

            expect(adjusterMock.mock.calls[6][0]).toEqual(["multiple", "1", "0", "2"]);
            expect(adjusterMock.mock.calls[6][2]).toBeDefined();
            expect(adjusterMock.mock.calls[6][3]).toEqual("second third");
        });
    });


    describe("tests partial schemas", () => {
        it("should make all fields of a schema optional", () => {
            const schema = new Schema("BaseCollection").load({
                text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                document: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document",
                    label: "Document",
                    fields: {
                        text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                        text2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text2"},
                    }
                },
                multiple: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple",
                    label: "Multiple",
                    items:  { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                },
                multipleDocument: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple",
                    label: "Multiple",
                    items:  {
                        type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document",
                        label: "Document",
                        fields: {
                            text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                            text2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text2"},
                        }
                    }
                },
                block: {
                    type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "block",
                    label: "block",
                    fields:  {
                        block1: {
                            type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document",
                            label: "Document",
                            fields: {
                                text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                                text2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text2"},
                            }
                        },
                        block2: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
                    }
                }
            });

            const newSchema = partialSchema(schema).getDefinition() as any;

            expect(newSchema.text.optional).toBeTruthy();
            expect(newSchema.document.optional).toBeTruthy();
            expect(newSchema.document.fields.text.optional).toBeTruthy();
            expect(newSchema.document.fields.text2.optional).toBeTruthy();
            expect(newSchema.multiple.optional).toBeTruthy();
            expect(newSchema.multipleDocument.optional).toBeTruthy();
            expect(newSchema.multipleDocument.items.fields.text.optional).toBeTruthy();
            expect(newSchema.multipleDocument.items.fields.text2.optional).toBeTruthy();
            expect(newSchema.block.optional).toBeTruthy();
            expect(newSchema.block.fields.block1.optional).toBeTruthy();
            expect(newSchema.block.fields.block1.fields.text.optional).toBeTruthy();
            expect(newSchema.block.fields.block1.fields.text2.optional).toBeTruthy();
            expect(newSchema.block.fields.block2.optional).toBeTruthy();
        
        });
    });


    describe("Tests getFieldByPath", () => {
        const schema = new Schema("BaseCollection").load({
            multiple: {
                type: "field", 
                name: "m1", 
                bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                fieldType: "multiple",
                label: "Multiple",
                items:  { 
                    type: "field", 
                    name: "m2", 
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                    fieldType: "multiple",
                    label: "Multiple",
                    items:  { 
                        type: "field", 
                        name: "m3", 
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                        fieldType: "multiple",
                        label: "Multiple",
                        items:  { 
                            type: "field", 
                            name: "end", 
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                            fieldType: "string", 
                            label: "Text"
                        },
                    },
                },
            },
            block: {
                type: "field",
                name: "block",
                bundle: "custom",
                fieldType: "block",
                label: "Select",
                fields: {
                    text: { 
                        type: "field", 
                        name: "Ok", 
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                        fieldType: "string", 
                        label: "Text"
                    },
                    check: { 
                        type: "field", 
                        name: "end", 
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
                        fieldType: "boolean", 
                        label: "Checked"
                    },
                }
            }
        });

        it("should give a field by a path", () => {
            const field1 = getFieldByPath(schema, ["block"]);
            expect(field1).toBeDefined();
            expect(field1).toBeInstanceOf(FieldBlock);

            const field2 = getFieldByPath(schema, ["block", "text"]);
            expect(field2).toBeDefined();
            expect(field2).toBeInstanceOf(FieldString);

            const field3 = getFieldByPath(schema, ["block", "check"]);
            expect(field3).toBeDefined();
            expect(field3).toBeInstanceOf(FieldBoolean);
        });
    });
    




});