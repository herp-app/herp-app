import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { IPermission } from "./Permission.js";
import type Role from "../user/Role.js";
import PermissionChecker from "./PermissionChecker.js";
import PermissionService from "./PermissionService.js";
import SchemaService from "../schemas/SchemaService.js";
import Schema from "../schemas/Schema.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import tenantSystemConfiguration from "../configurations/TenantSystemConfigurations.js";

/**
 * @file The read mask judges a populated record wherever a content record holds it: as the
 * reference of a list's document, as the entry of a keyValue, as a backwards reference, as an
 * asset — not only as a top-level reference or a list of references. A role that may not read
 * the populated record keeps its hid wherever it sits in a list or a keyValue (an entry, or a
 * reference in an item's document), so a row saved back keeps its reference, and loses a single
 * reference outside them; a role that may read it keeps it. The choice of a content record's block
 * keeps its hid as well. A populated single reference whose own `_hid` names another type than its
 * field declares is judged by that type, and a populated record whose reader hides one of its
 * fields loses its `_label`. The references inside a config's lists are its structure (a form's
 * slots name its views) and stay populated for whoever reads the config, and a config's block
 * loses an unreadable choice as a whole, as before. The populated tenant is shown whole to every
 * reader only when it is a tenant; a record of another type in that field is judged as what it is.
 * A record whose mask hides more than 130,000 paths (an unreadable populated record with that
 * many keys, also below a readable one) lists them all; spreading the paths onto the stack threw.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const HOLDER = "Content__nested__holder";
const SECRET = "Content__nested__secret";
/** A type the holder's fields do not name: a populated record of it in `ref` names another type than the field declares. */
const FOREIGN = "Content__nested__foreign";
const ASSETS = "Content__system__assets";
const CONFIG = "Nestedconfig";
const CONFIG_TARGET = "Nestedview";
/** A record that holds a populated record of its own type and a list of secrets. */
const BOX = "Content__nested__box";

const SECRET_HID = `${SECRET}.6ae9cd4141752bf2b7dfdb6f`;
const BACK_HID = `${SECRET}.6ae9cd4136252185db93e32d`;
const ASSET_HID = `${ASSETS}.6ae9cd41c9654b07e1aac04f`;
const HOLDER_HID = `${HOLDER}.6ae9cd41be75c1636c3248b0`;
const FOREIGN_HID = `${FOREIGN}.6ae9e85a47577e2a6900bc4c`;
const TENANTS = "Content__system__tenants";
const USERS = "Content__system__users";
const TENANT_HID = `${TENANTS}.6aea0e349a8d4a561e9551fb`;
const USER_HID = `${USERS}.6aea0e34c3dcaa840a5c6f9c`;

const field = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({
    type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra,
});
const text = (name: string): IField => field(name, "string");
const referenceTo = (type: string, name: string): IField => field(name, "reference", { reference: { type } });

const secret = (hid: string = SECRET_HID): IValues => ({ _hid: hid, title: "TOP-SECRET-VALUE" });
const asset = (): IValues => ({ _hid: ASSET_HID, filename: "TOP-SECRET-VALUE.pdf" });

describe("PermissionChecker: populated records nested in a content record", () => {

    const test = new TestSetup();
    const ps = PermissionService.getInstance();

    beforeAll(async () => {
        await test.beforeAll();
        // Registers the system tenant field (bootstrap does the same), so the checker knows it by hid.
        tenantSystemConfiguration();
        const tenantField = String(SystemConfigurationService.getInstance().getHid("field", "system", "tenant"));
        SchemaService.getInstance().setSchemaGeneric(new Schema(SECRET).load({
            title: text("title"),
            holder: referenceTo(HOLDER, "holder"),
            other: referenceTo(FOREIGN, "other"),
        }));
        SchemaService.getInstance().setSchemaGeneric(new Schema(HOLDER).load({
            name: text("name"),
            ref: referenceTo(SECRET, "ref"),
            rows: field("rows", "multiple", { items: field("row", "document", { fields: { note: text("note"), ref: referenceTo(SECRET, "ref") } }) }),
            kvRows: field("kvRows", "keyValue", { items: field("kvRow", "document", { fields: { note: text("note"), ref: referenceTo(SECRET, "ref") } }) }),
            linked: field("linked", "multiple", { items: referenceTo(SECRET, "linked") }),
            kvRefs: field("kvRefs", "keyValue", { items: referenceTo(SECRET, "kvRefs") }),
            back: field("back", "multiple", { items: field("back", "referenceBackwards", { reference: { type: SECRET, field: "holder", fieldKey: "holder" } }) }),
            file: field("file", "asset", { assetType: "AssetType.6b0000000000000000000120" }),
            blkRef: field("blkRef", "block", { fields: { note: text("note"), ref: referenceTo(SECRET, "ref") } }),
            blkFile: field("blkFile", "block", { fields: { note: text("note"), file: field("file", "asset", { assetType: "AssetType.6b0000000000000000000120" }) } }),
            tenant: { ...referenceTo(TENANTS, "tenant"), _hid: tenantField, protected: true },
        }));
        SchemaService.getInstance().setSchemaGeneric(new Schema(BOX).load({
            name: text("name"),
            inner: referenceTo(BOX, "inner"),
            secrets: field("secrets", "multiple", { items: referenceTo(SECRET, "secrets") }),
        }));
        SchemaService.getInstance().setSchemaGeneric(new Schema(CONFIG_TARGET).load({ title: text("title") }));
        SchemaService.getInstance().setSchemaGeneric(new Schema(CONFIG).load({
            main: referenceTo(CONFIG_TARGET, "main"),
            slots: field("slots", "multiple", { items: field("slot", "document", { fields: { target: referenceTo(CONFIG_TARGET, "target") } }) }),
            action: field("action", "block", { fields: { link: referenceTo(CONFIG_TARGET, "link") } }),
        }));
    });
    beforeEach(async () => {
        await test.beforeEach();
    });
    afterEach(async () => {
        await test.afterEach();
    });
    afterAll(async () => {
        await test.afterAll();
    });

    const roleOf = (permissions: Array<IPermission>): Role => test.createRole(ContentGenerator.users.role(permissions));
    const readerOf = (type: string, role: Role): PermissionChecker =>
        new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(type, ["read"])), [role]);

    const holder = (): IValues => ({
        _hid: HOLDER_HID,
        name: "Holder",
        ref: secret(),
        rows: [{ note: "visible", ref: secret() }],
        kvRows: { a: { note: "visible", ref: secret() } },
        linked: [secret()],
        kvRefs: { a: secret() },
        back: [secret(BACK_HID)],
        file: asset(),
    });

    it("keeps the hid of a reference in a list or a keyValue and drops a single one the role may not read", () => {
        const checker = readerOf(HOLDER, roleOf([ContentGenerator.users.permission(HOLDER, ["read"])]));
        const input = holder();
        const before = JSON.parse(JSON.stringify(input));

        const shown = checker.applyPermissionOnContent(input);

        expect(shown).toEqual({
            _hid: HOLDER_HID,
            name: "Holder",
            rows: [{ note: "visible", ref: SECRET_HID }],
            kvRows: { a: { note: "visible", ref: SECRET_HID } },
            linked: [SECRET_HID],
            kvRefs: { a: SECRET_HID },
            back: [BACK_HID],
        });
        expect(JSON.stringify(shown)).not.toContain("TOP-SECRET-VALUE");
        expect(input).toEqual(before);
    });

    it("lists the paths a write check omits of the same record", () => {
        const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(HOLDER, ["update"])), [
            roleOf([ContentGenerator.users.permission(HOLDER, ["all"])]),
        ]);

        expect(checker.getNotPermittedFieldPaths(holder())).toEqual([
            ["ref"],
            ["rows", "0", "ref", "title"],
            ["kvRows", "a", "ref", "title"],
            ["linked", "0", "title"],
            ["kvRefs", "a", "title"],
            ["back", "0", "title"],
            ["file"],
        ]);
    });

    it("shows every populated record to a role that may read them", () => {
        const checker = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"]),
            ContentGenerator.users.permission(ASSETS, ["read"]),
        ]));

        expect(checker.applyPermissionOnContent(holder())).toEqual(holder());
    });

    it("judges a populated record by the fields its own type hides", () => {
        const checker = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"], { type: "disallow", fields: ["title"] }),
            ContentGenerator.users.permission(ASSETS, ["read"]),
        ]));

        const shown = checker.applyPermissionOnContent(holder());

        expect(shown.rows).toEqual([{ note: "visible", ref: { _hid: SECRET_HID } }]);
        expect(shown.kvRows).toEqual({ a: { note: "visible", ref: { _hid: SECRET_HID } } });
        expect(shown.kvRefs).toEqual({ a: { _hid: SECRET_HID } });
        expect(shown.back).toEqual([{ _hid: BACK_HID }]);
        expect(shown.file).toEqual(asset());
    });

    it("judges a populated single reference by the type its own hid names, not the one its field declares", () => {
        // `ref` declares the secrets; the populated record is of another type (a forged or stale
        // value). Reading the declared type does not read it.
        const foreign = (): IValues => ({ _hid: HOLDER_HID, name: "Holder", ref: { _hid: FOREIGN_HID, title: "TOP-SECRET-VALUE" } });
        const declaredOnly = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"]),
        ]));
        expect(declaredOnly.applyPermissionOnContent(foreign())).toEqual({ _hid: HOLDER_HID, name: "Holder" });

        const foreignReader = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(FOREIGN, ["read"]),
        ]));
        expect(foreignReader.applyPermissionOnContent(foreign())).toEqual(foreign());
    });

    it("drops the label of a populated record whose reader hides one of its fields, and keeps it otherwise", () => {
        const labelled = (): IValues => ({ ...secret(), _label: "TOP-SECRET-VALUE" });
        const content = (): IValues => ({ _hid: HOLDER_HID, name: "Holder", ref: labelled(), linked: [labelled()] });

        const titleHidden = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"], { type: "disallow", fields: ["title"] }),
        ]));
        expect(titleHidden.applyPermissionOnContent(content())).toEqual({
            _hid: HOLDER_HID, name: "Holder", ref: { _hid: SECRET_HID }, linked: [{ _hid: SECRET_HID }],
        });

        const allRead = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"]),
        ]));
        expect(allRead.applyPermissionOnContent(content())).toEqual(content());
        // A record that loses only a record it names keeps its own label: the label is built from
        // its own values, the records it names as hids.
        const naming = { _hid: HOLDER_HID, name: "Holder", ref: { ...labelled(), other: { _hid: FOREIGN_HID, title: "FOREIGN" } } };
        expect(allRead.applyPermissionOnContent(naming)).toEqual({ _hid: HOLDER_HID, name: "Holder", ref: labelled() });
    });

    it("keeps the hid of an unreadable reference or asset a block chose, on a read and in a write payload", () => {
        const content = (): IValues => ({ _hid: HOLDER_HID, name: "Holder", blkRef: { ref: secret() }, blkFile: { file: asset() } });

        const reader = readerOf(HOLDER, roleOf([ContentGenerator.users.permission(HOLDER, ["read"])]));
        expect(reader.applyPermissionOnContent(content())).toEqual({
            _hid: HOLDER_HID, name: "Holder", blkRef: { ref: SECRET_HID }, blkFile: { file: ASSET_HID },
        });

        const writer = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(HOLDER, ["update"])), [
            roleOf([ContentGenerator.users.permission(HOLDER, ["all"])]),
        ]);
        expect(writer.getNotPermittedFieldPaths(content())).toEqual([
            ["blkRef", "ref", "title"],
            ["blkFile", "file", "filename"],
        ]);
    });

    it("shows the tenant whole only when it is a tenant, and judges a record of another type in its field as what it is", () => {
        const content = (tenant: IValues): IValues => ({ _hid: HOLDER_HID, name: "Holder", tenant });
        const realTenant = (): IValues => ({ _hid: TENANT_HID, title: "Tenant" });

        // The request's tenant: whole for a role that may not read tenants at all.
        const tenantDenied = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(TENANTS, ["read"], { type: "disallow" }),
        ]));
        expect(tenantDenied.applyPermissionOnContent(content(realTenant()))).toEqual(content(realTenant()));

        // A record of another type in the tenant field (a secret, a user) is a read of that record.
        const holderOnly = readerOf(HOLDER, roleOf([ContentGenerator.users.permission(HOLDER, ["read"])]));
        for (const named of [secret(), { _hid: USER_HID, email: "admin@example.test" }]) {
            expect(holderOnly.applyPermissionOnContent(content(named))).toEqual({ _hid: HOLDER_HID, name: "Holder" });
            expect(holderOnly.getNotPermittedFieldPaths(content(named))).toEqual([["tenant"]]);
        }
        const secretReader = readerOf(HOLDER, roleOf([
            ContentGenerator.users.permission(HOLDER, ["read"]),
            ContentGenerator.users.permission(SECRET, ["read"]),
        ]));
        expect(secretReader.applyPermissionOnContent(content(secret()))).toEqual(content(secret()));
    });

    it("keeps the references inside a config's lists, its structure, as before", () => {
        const checker = readerOf(CONFIG, roleOf([ContentGenerator.users.permission(CONFIG, ["read"])]));
        const target = { _hid: `${CONFIG_TARGET}.6ae9cd428b4fc38cf146ca82`, title: "Structure" };

        // A config's block keeps losing an unreadable choice as a whole (MenuResolver hides a menu
        // whose `action.link` it lost).
        expect(checker.applyPermissionOnContent({
            _hid: `${CONFIG}.6ae9cd42ac7ffa300aef695a`,
            main: target,
            slots: [{ target }],
            action: { link: target },
        })).toEqual({
            _hid: `${CONFIG}.6ae9cd42ac7ffa300aef695a`,
            slots: [{ target }],
            action: {},
        });
    });

    describe("a mask that hides more than 130,000 paths", () => {
        /** A populated secret with `keys` values besides its hid: each is a path a role without secret rights does not get. */
        const largeSecret = (keys: number): IValues => {
            const values: IValues = { _hid: SECRET_HID };
            for (let index = 0; index < keys; index++) {
                values[`v${index}`] = index;
            }
            return values;
        };
        const KEYS = 130_000;

        it("lists every key of an unreadable record in a list, without a stack overflow", () => {
            const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(HOLDER, ["update"])), [
                roleOf([ContentGenerator.users.permission(HOLDER, ["all"])]),
            ]);

            const paths = checker.getNotPermittedFieldPaths({ _hid: HOLDER_HID, name: "Holder", linked: [largeSecret(KEYS)] });

            expect(paths).toHaveLength(KEYS);
            expect([paths[0], paths[KEYS - 1]]).toEqual([["linked", "0", "v0"], ["linked", "0", `v${KEYS - 1}`]]);
        });

        it("lists them below a readable record too", () => {
            const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(BOX, ["update"])), [
                roleOf([ContentGenerator.users.permission(BOX, ["all"])]),
            ]);
            const inner = { _hid: `${BOX}.6aec1f0e3b2a19d8c7b6a501`, name: "inner", secrets: [largeSecret(KEYS)] };

            const paths = checker.getNotPermittedFieldPaths({ _hid: `${BOX}.6aec1f0e3b2a19d8c7b6a502`, name: "outer", inner });

            expect(paths).toHaveLength(KEYS);
            expect(paths[0]).toEqual(["inner", "secrets", "0", "v0"]);
        });
    });
});
