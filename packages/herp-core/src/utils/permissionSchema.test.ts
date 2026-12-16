import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    ACTING_APP_ACTIONS,
    CLOUD_PERMISSION_SCHEMA,
    IDENTITY_PERMISSION_SCHEMA,
    OWN_ACTIONS,
    grantSchemaCovers,
    isActingAppCheck,
    isActingAppEntry,
    isAdministratorEntry,
    isAdministratorGrant,
    isCloudManageEntry,
    isCloudManageGrant,
    isIdentityEntry,
    isIdentityGrant,
    isOwnAction,
    ownActionOf,
    specialFlagSchema,
} from "./permissionSchema.js";

/**
 * @file Specs of the shared permission schema rules: grant coverage by whole segments, `Special`
 * flags, the administrator, identity and Cloud Connect entries, the own actions, and what an app
 * acting as a user may still be granted (fail-closed by root and action).
 */

describe("grantSchemaCovers", () => {
    it("covers the schema it names and its descendants by whole segment", () => {
        assert.equal(grantSchemaCovers("Content", "Content"), true);
        assert.equal(grantSchemaCovers("Content", "Content__ordermanagement__calculationResult"), true);
        assert.equal(grantSchemaCovers("Content__ordermanagement", "Content__ordermanagement__order"), true);
        assert.equal(grantSchemaCovers("Content__ordermanagement__calculation", "Content__ordermanagement__calculation"), true);
        assert.equal(grantSchemaCovers("Version", "Version__his__order"), true);
        assert.equal(grantSchemaCovers("Workflow__ordermanagement__workflowNewOrderFromInquiry", "Workflow__ordermanagement__workflowNewOrderFromInquiry__inquiry-to-order"), true);
        assert.equal(grantSchemaCovers("Workflow__ordermanagement__workflowNewOrderFromInquiry__inquiry-to-order", "Workflow__ordermanagement__workflowNewOrderFromInquiry__inquiry-to-order"), true);
    });

    it("never covers a schema that merely begins with the same letters", () => {
        assert.equal(grantSchemaCovers("Content__ordermanagement__calculation", "Content__ordermanagement__calculationResult"), false);
        assert.equal(grantSchemaCovers("Content__his", "Content__hisGeneral__article"), false);
        assert.equal(grantSchemaCovers("Form", "FormCollaboration"), false);
        assert.equal(grantSchemaCovers("Asset", "AssetType"), false);
        assert.equal(grantSchemaCovers("Field", "FieldWidgetType"), false);
        assert.equal(grantSchemaCovers("Workflow__ordermanagement__workflowNewOrder", "Workflow__ordermanagement__workflowNewOrderFromInquiry"), false);
    });

    it("never covers a parent, a sibling or a schema it only appears in", () => {
        assert.equal(grantSchemaCovers("Content__ordermanagement__order", "Content__ordermanagement"), false);
        assert.equal(grantSchemaCovers("Content__ordermanagement__order", "Content__ordermanagement__inquiry"), false);
        assert.equal(grantSchemaCovers("ordermanagement", "Content__ordermanagement__order"), false);
        assert.equal(grantSchemaCovers("Content", "Version__Content"), false);
    });

    it("lets a grant ending in __ cover what follows it", () => {
        assert.equal(grantSchemaCovers("Content__his__", "Content__his__order"), true);
        assert.equal(grantSchemaCovers("Content__his__", "Content__hisGeneral__article"), false);
    });

    it("anchors a regular expression the same way, reaching into a segment only where it says so", () => {
        assert.equal(grantSchemaCovers("Content__his.*", "Content__his__order"), true);
        assert.equal(grantSchemaCovers("Content__his.*", "Content__hisGeneral__article"), true);
        assert.equal(grantSchemaCovers("Content__(crm|shop)", "Content__shop__orders"), true);
        assert.equal(grantSchemaCovers("Content__(crm|shop)", "Content__shopping__orders"), false);
        assert.equal(grantSchemaCovers(".*__notes", "Content__crm__notes"), true);
        assert.equal(grantSchemaCovers("__notes", "Content__crm__notes"), false);
        assert.equal(grantSchemaCovers("^Content__crm$", "Content__crm"), true);
        assert.equal(grantSchemaCovers("^Content__crm$", "Content__crm__notes"), false);
        assert.equal(grantSchemaCovers("Content__(crm|shop)__", "Content__crm__notes"), true);
    });

    it("keeps a pattern inside its group and throws on one that is no regular expression", () => {
        assert.equal(grantSchemaCovers("Content|Version", "Version__his__order"), true);
        assert.equal(grantSchemaCovers("Content|Version", "VersionHistory"), false);
        assert.throws(() => grantSchemaCovers("Content__(", "Content__crm"), SyntaxError);
        assert.throws(() => grantSchemaCovers("Content__crm)|(.*", "Version__his"), SyntaxError);
    });
});

describe("specialFlagSchema", () => {
    it("joins flat fields onto Special", () => {
        assert.equal(specialFlagSchema(["content", "createdFields"]), "Special__content__createdFields");
        assert.equal(specialFlagSchema(["admin"]), "Special__admin");
    });

    it("splits dotted fields into their levels", () => {
        assert.equal(specialFlagSchema(["content.createdFields"]), "Special__content__createdFields");
        assert.equal(specialFlagSchema(["content", "created.fields"]), "Special__content__created__fields");
    });

    it("is the bare Special without fields", () => {
        assert.equal(specialFlagSchema([]), "Special");
        assert.equal(specialFlagSchema(undefined), "Special");
        assert.equal(specialFlagSchema(), "Special");
    });
});

describe("isAdministratorEntry and isAdministratorGrant", () => {
    const allowed = { type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] };
    const denied = { type: "disallow", schema: "Special", fields: ["admin"], actions: ["all"] };
    const row = { schema: "Special", fields: ["admin"], actions: ["all"] };

    it("recognises the administrator entry allowed or denied, and grants only when allowed", () => {
        assert.equal(isAdministratorEntry(allowed), true);
        assert.equal(isAdministratorGrant(allowed), true);
        assert.equal(isAdministratorEntry(denied), true);
        assert.equal(isAdministratorGrant(denied), false);
    });

    it("recognises a row without a type by its shape but never as a grant", () => {
        assert.equal(isAdministratorEntry(row), true);
        assert.equal(isAdministratorGrant(row), false);
    });

    it("does not take another Special flag for the administrator", () => {
        const flag = { type: "allow", schema: "Special", fields: ["content", "createdFields"], actions: ["all"] };
        assert.equal(isAdministratorEntry(flag), false);
        assert.equal(isAdministratorGrant(flag), false);
    });

    it("reads only the first field, as stored", () => {
        const second = { type: "allow", schema: "Special", fields: ["content", "admin"], actions: ["all"] };
        const afterNull = { type: "allow", schema: "Special", fields: [null, "admin"], actions: ["all"] };
        assert.equal(isAdministratorGrant(second), false);
        assert.equal(isAdministratorGrant(afterNull), false);
    });

    it("needs the fields as a list", () => {
        const text = { type: "allow", schema: "Special", fields: "admin", actions: ["all"] };
        const none = { type: "allow", schema: "Special", actions: ["all"] };
        assert.equal(isAdministratorEntry(text), false);
        assert.equal(isAdministratorEntry(none), false);
    });

    it("matches the Special schema exactly, never a pattern or the flat flag name", () => {
        const pattern = { type: "allow", schema: ".*", fields: ["admin"], actions: ["all"] };
        const flat = { type: "allow", schema: "Special__admin", fields: ["admin"], actions: ["all"] };
        assert.equal(isAdministratorGrant(pattern), false);
        assert.equal(isAdministratorGrant(flat), false);
    });
});

describe("isIdentityEntry and isIdentityGrant", () => {
    it("is the System__identity schema", () => {
        assert.equal(IDENTITY_PERMISSION_SCHEMA, "System__identity");
    });

    it("recognises an exact entry with manage or all, and grants only when allowed", () => {
        const manage = { type: "allow", schema: "System__identity", actions: ["manage"] };
        const all = { type: "allow", schema: "System__identity", actions: ["read", "all"] };
        const denied = { type: "disallow", schema: "System__identity", actions: ["manage"] };
        assert.equal(isIdentityGrant(manage), true);
        assert.equal(isIdentityGrant(all), true);
        assert.equal(isIdentityEntry(denied), true);
        assert.equal(isIdentityGrant(denied), false);
    });

    it("needs the manage or all action", () => {
        const read = { type: "allow", schema: "System__identity", actions: ["read"] };
        const text = { type: "allow", schema: "System__identity", actions: "manage" };
        assert.equal(isIdentityEntry(read), false);
        assert.equal(isIdentityEntry(text), false);
    });

    it("does not count a broader grant or a pattern that matches", () => {
        const system = { type: "allow", schema: "System", actions: ["all"] };
        const systemManage = { type: "allow", schema: "System", actions: ["manage"] };
        const pattern = { type: "allow", schema: "System__ident.*", actions: ["manage"] };
        const everything = { type: "allow", schema: ".*", actions: ["all"] };
        for (const entry of [system, systemManage, pattern, everything]) {
            assert.equal(isIdentityEntry(entry), false);
        }
    });

    it("is not narrowed by fields or a filter", () => {
        const narrowed = { type: "allow", schema: "System__identity", actions: ["manage"], fields: ["roles"], filter: "{}" };
        assert.equal(isIdentityGrant(narrowed), true);
    });
});

describe("isCloudManageEntry and isCloudManageGrant", () => {
    it("is the System__cloud schema", () => {
        assert.equal(CLOUD_PERMISSION_SCHEMA, "System__cloud");
    });

    it("recognises an exact entry with manage or all, and grants only when allowed", () => {
        const manage = { type: "allow", schema: "System__cloud", actions: ["manage"] };
        const all = { type: "allow", schema: "System__cloud", actions: ["read", "all"] };
        const denied = { type: "disallow", schema: "System__cloud", actions: ["manage"] };
        const row = { schema: "System__cloud", actions: ["manage"] };
        assert.equal(isCloudManageGrant(manage), true);
        assert.equal(isCloudManageGrant(all), true);
        assert.equal(isCloudManageEntry(denied), true);
        assert.equal(isCloudManageGrant(denied), false);
        assert.equal(isCloudManageEntry(row), true);
        assert.equal(isCloudManageGrant(row), false);
    });

    it("needs the manage or all action: read shows the state but manages nothing", () => {
        const read = { type: "allow", schema: "System__cloud", actions: ["read"] };
        const text = { type: "allow", schema: "System__cloud", actions: "manage" };
        const none = { type: "allow", schema: "System__cloud" };
        for (const entry of [read, text, none]) {
            assert.equal(isCloudManageEntry(entry), false);
        }
    });

    it("does not count a broader grant or a pattern that matches", () => {
        const system = { type: "allow", schema: "System", actions: ["all"] };
        const systemManage = { type: "allow", schema: "System", actions: ["manage"] };
        const pattern = { type: "allow", schema: "System__cl.*", actions: ["manage"] };
        const prefix = { type: "allow", schema: "Sys", actions: ["all"] };
        const everything = { type: "allow", schema: ".*", actions: ["all"] };
        const longer = { type: "allow", schema: "System__cloudApps", actions: ["manage"] };
        for (const entry of [system, systemManage, pattern, prefix, everything, longer]) {
            assert.equal(isCloudManageEntry(entry), false, entry.schema);
        }
    });

    it("keeps identity and cloud management apart", () => {
        const identity = { type: "allow", schema: "System__identity", actions: ["manage"] };
        const cloud = { type: "allow", schema: "System__cloud", actions: ["manage"] };
        assert.equal(isCloudManageGrant(identity), false);
        assert.equal(isIdentityGrant(cloud), false);
    });

    it("does not take the administrator entry for a grant of its own; callers let administrators through", () => {
        const admin = { type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] };
        assert.equal(isCloudManageGrant(admin), false);
    });
});

describe("own actions", () => {
    it("name the base action they narrow to the user's own records", () => {
        assert.deepEqual(OWN_ACTIONS, { readOwn: "read", updateOwn: "update", deleteOwn: "delete" });
    });

    it("are recognised by name only", () => {
        assert.equal(isOwnAction("readOwn"), true);
        assert.equal(isOwnAction("deleteOwn"), true);
        assert.equal(isOwnAction("read"), false);
        assert.equal(isOwnAction("createOwn"), false);
        assert.equal(isOwnAction("constructor"), false);
        assert.equal(isOwnAction(undefined), false);
    });

    it("map a base action to its own variant, where it has one", () => {
        assert.equal(ownActionOf("update"), "updateOwn");
        assert.equal(ownActionOf("create"), undefined);
        assert.equal(ownActionOf("all"), undefined);
    });
});

describe("an app acting as a user", () => {
    describe("isActingAppCheck", () => {
        it("passes every action on the user's data, own actions as their base action", () => {
            const passing: Array<[string, Array<string>]> = [
                ["Content__his__order", ["create"]],
                ["Content__his__order", ["update", "bulkOperations"]],
                ["Content__his__order", ["readOwn"]],
                ["Content__crm__notes", ["deleteOwn", "updateOwn"]],
                ["Asset", ["delete"]],
                ["Comment__his__order", ["create"]],
                ["Version__his__order", ["reconstruct"]],
                ["WorkflowTask", ["update"]],
                ["FormCollaboration", ["join", "change"]],
                ["Context", ["use"]],
            ];
            for (const [schema, actions] of passing) {
                assert.equal(isActingAppCheck(schema, actions), true, `${schema} ${actions.join(",")}`);
            }
        });

        it("passes starting a workflow, extending a vocabulary and the configuration reads", () => {
            const passing: Array<[string, Array<string>]> = [
                ["Workflow__his__invoice__key", ["execute"]],
                ["Workflow", ["read"]],
                ["Vocabulary", ["extend"]],
                ["Form", ["read"]],
                ["Entity__his__order", ["read"]],
                ["FieldWidgetType", ["read"]],
                ["LayoutEmbedded", ["read"]],
                ["Persona", ["read"]],
            ];
            for (const [schema, actions] of passing) {
                assert.equal(isActingAppCheck(schema, actions), true, `${schema} ${actions.join(",")}`);
            }
        });

        it("refuses every configuration write and the curation of vocabularies", () => {
            const refused: Array<[string, Array<string>]> = [
                ["Form", ["update"]],
                ["Workflow", ["create"]],
                ["Workflow", ["update"]],
                ["Workflow", ["delete"]],
                ["Entity", ["create"]],
                ["Bundle", ["delete"]],
                ["Menu", ["update"]],
                ["FieldWidgetType", ["update"]],
                ["LayoutEmbedded", ["create"]],
                ["Vocabulary", ["manage"]],
            ];
            for (const [schema, actions] of refused) {
                assert.equal(isActingAppCheck(schema, actions), false, `${schema} ${actions.join(",")}`);
            }
        });

        it("refuses apps, the instance, identities, Cloud Connect and the Special flags", () => {
            const refused: Array<[string, Array<string>]> = [
                ["App", ["read"]],
                ["App", ["install"]],
                ["App", ["task"]],
                ["System", ["read"]],
                ["System", ["update"]],
                ["System__identity", ["manage"]],
                ["System__cloud", ["read"]],
                ["Special__content__createdFields", ["create"]],
                ["Special", ["all"]],
                ["Configuration", ["reload"]],
                ["SearchIndex", ["manage"]],
            ];
            for (const [schema, actions] of refused) {
                assert.equal(isActingAppCheck(schema, actions), false, `${schema} ${actions.join(",")}`);
            }
        });

        it("is fail-closed: an unknown root, an inherited key, an unlisted action or no action at all", () => {
            assert.equal(isActingAppCheck("Foo", ["read"]), false);
            assert.equal(isActingAppCheck("constructor", ["read"]), false);
            assert.equal(isActingAppCheck("__proto__", ["read"]), false);
            assert.equal(isActingAppCheck("toString", ["read"]), false);
            assert.equal(isActingAppCheck("Content__his__order", []), false);
            assert.equal(isActingAppCheck("Content__his__order", ["all"]), false);
            assert.equal(isActingAppCheck("Content__his__order", ["read", "manage"]), false);
            assert.equal(isActingAppCheck("Contents__his__order", ["read"]), false);
        });

        it("judges the root by whole segments, never by its first letters", () => {
            assert.equal(isActingAppCheck("FormCollaboration", ["join"]), true);
            assert.equal(isActingAppCheck("Form", ["join"]), false);
            assert.equal(isActingAppCheck("AssetType", ["read"]), true);
            assert.equal(isActingAppCheck("AssetType", ["delete"]), false);
        });

        it("lists only platform module roots, each with at least one action", () => {
            for (const [root, actions] of Object.entries(ACTING_APP_ACTIONS)) {
                assert.equal(root.includes("__"), false, root);
                assert.ok(actions.length > 0, root);
            }
            for (const root of ["App", "System", "Special", "Configuration", "SearchIndex"]) {
                assert.equal(Object.prototype.hasOwnProperty.call(ACTING_APP_ACTIONS, root), false, root);
            }
        });
    });

    describe("isActingAppEntry", () => {
        it("keeps a plain entry on a listed root and every pattern", () => {
            for (const schema of ["Content", "Content__his", "Content__his__", "Asset", "Form", "Content__his.*", ".*", "Content__(crm|shop)"]) {
                assert.equal(isActingAppEntry({ schema }), true, schema);
            }
        });

        it("drops Special (the administrator included), System, identities, apps and the instance", () => {
            for (const schema of ["Special", "Special__content__createdFields", "System", "System__identity", "System__cloud", "App", "Configuration", "SearchIndex", "Foo", "constructor"]) {
                assert.equal(isActingAppEntry({ schema }), false, schema);
            }
        });

        it("drops an entry without a schema", () => {
            assert.equal(isActingAppEntry({}), false);
            assert.equal(isActingAppEntry({ schema: undefined }), false);
            assert.equal(isActingAppEntry({ schema: 42 }), false);
        });
    });
});
