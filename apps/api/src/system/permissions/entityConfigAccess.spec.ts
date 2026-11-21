import type { IEntity } from "../entities/Entity.js";
import { contentTypeOf } from "herp-types";
import type { IBundle } from "../bundles/Bundle.js";
import type Role from "../user/Role.js";
import type User from "../user/User.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import EntityService from "../entities/EntityService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { subjectOf } from "./PermissionChecker.js";
import { ENTITY_STRUCTURE_ACTIONS, userHasEntityContentAccess } from "./entityConfigAccess.js";

/**
 * @file Unit tests of the entity-config gate: the reference shapes it reads the entity from, the
 * shapes it fails closed on, the unbound configs it leaves to the generic grant, and the content
 * rights that open an entity's structure.
 */

describe("userHasEntityContentAccess", () => {

    const test = new TestSetup();

    let bundle: IBundle;
    let entity: IEntity;
    const contentSchema = () => contentTypeOf(bundle.name, entity.name);
    const entityHid = () => entity._hid.toString();

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        entity = ConfigurationGenerator.entities.entity({
            name: "gated",
            fields: [{ ...ConfigurationGenerator.fields.fieldString(), name: "title" }],
            numberOfFields: 0,
            bundle: bundle._hid.toString(),
        });
        test.addConfiguration(bundle);
        test.addConfiguration(entity);
        await test.beforeAll();
    });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });
    afterAll(async () => { await test.afterAll(); });

    /** A user holding `Entity:read` plus the given actions on the test entity's content. */
    const userWith = (actions: string[]): User => test.createUser(ContentGenerator.users.user([
        ContentGenerator.users.permission("Entity", ["read"]),
        ...(actions.length > 0 ? [ContentGenerator.users.permission(contentSchema(), actions)] : []),
    ]));

    const gate = async (user: User, ref: unknown, actions: ReadonlyArray<string> = ["read"]): Promise<boolean> => {
        const roles: Array<Role> = await user.getRoles();
        return userHasEntityContentAccess(ref, roles, actions, subjectOf(user));
    };

    /** Every shape a reference to the test entity arrives in. */
    const referenceShapes = (): Array<[string, unknown]> => [
        ["hid string", entityHid()],
        ["HerpId", new HerpId(entityHid())],
        ["{ _hid: string }", { _hid: entityHid() }],
        ["{ _hid: HerpId }", { _hid: new HerpId(entityHid()) }],
        ["{ _hid: { _hid: HerpId } }", { _hid: { _hid: new HerpId(entityHid()) } }],
        ["Entity instance", EntityService.getInstance().getEntityById(entityHid())],
    ];

    it("reads the entity out of every reference shape", async () => {
        const reader = userWith(["read"]);
        const outsider = userWith([]);
        for (const [label, ref] of referenceShapes()) {
            expect([label, await gate(reader, ref)]).toEqual([label, true]);
            // Closed for the outsider: the shape named the entity, it was not read as "no entity".
            expect([label, await gate(outsider, ref)]).toEqual([label, false]);
        }
    });

    it("fails closed on a value that carries no readable hid", async () => {
        const outsider = userWith([]);
        const reader = userWith(["read"]);
        const unreadable: Array<[string, unknown]> = [
            // eslint-disable-next-line no-new-wrappers -- a String object is the case under test
            ["String object", new String(entityHid())],
            ["array", [entityHid()]],
            ["record without _hid", { name: "gated" }],
            ["record with an empty _hid", { _hid: "" }],
            ["number", 42],
        ];
        for (const [label, ref] of unreadable) {
            expect([label, await gate(outsider, ref)]).toEqual([label, false]);
            // Even a user with every right: a reference the gate cannot read never opens it.
            expect([label, await gate(reader, ref)]).toEqual([label, false]);
        }
    });

    it("leaves a config bound to no entity, or to an unknown one, to the generic grant", async () => {
        const outsider = userWith([]);
        for (const ref of [undefined, null, "", "Entity.0123456789abcdef01234567"]) {
            expect(await gate(outsider, ref)).toBe(true);
        }
    });

    it("opens the structure for read, create or update, and for nothing else", async () => {
        for (const action of ["read", "create", "update"]) {
            expect([action, await gate(userWith([action]), entityHid(), ENTITY_STRUCTURE_ACTIONS)]).toEqual([action, true]);
        }
        expect(await gate(userWith(["delete"]), entityHid(), ENTITY_STRUCTURE_ACTIONS)).toBe(false);
        expect(await gate(userWith([]), entityHid(), ENTITY_STRUCTURE_ACTIONS)).toBe(false);
    });

    it("keeps content reads on read: a create-only role does not pass a read gate", async () => {
        expect(await gate(userWith(["create"]), entityHid(), ["read"])).toBe(false);
    });
});
