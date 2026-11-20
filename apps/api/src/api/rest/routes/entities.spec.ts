import type { FastifyInstance } from "fastify";
import type User from "../../../system/user/User.js";
import Fastify from "fastify";
import TestSetup from "../../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import { routeEntities } from "./entities.js";

/**
 * @file Specs for the entity config routes: GET /api/entities hands the populateLevel it declares
 * to the resolver, and without one the list populates a single level instead of following every
 * reference.
 *
 * The routes run on a bare Fastify instance; a hook stands in for the auth plugin and puts the
 * reading user on the request.
 */

interface IListBody {
    data: Array<{ _hid?: unknown; fields?: Record<string, unknown> }>;
}

describe("GET /api/entities", () => {

    const test = new TestSetup();

    // entity → field (hop 1) → the field's input widget (hop 2)
    const bundle = ConfigurationGenerator.bundles.bundle();
    const field = ConfigurationGenerator.fields.fieldString();
    const widget = ConfigurationGenerator.fieldWidgets.stringMultiline(field._hid.toString());
    const entity = ConfigurationGenerator.entities.entity({numberOfFields: 0, bundle: bundle._hid.toString()});
    (entity.fields as Record<string, unknown>)[field.name] = field._hid;

    let fastify: FastifyInstance;
    let reader: User;

    /** The entity's `fields.<name>` value in a list response. */
    const listedField = async (query: string): Promise<unknown> => {
        const response = await fastify.inject({method: "GET", url: `/api/entities${query}`});
        expect(response.statusCode).toBe(200);
        const body = response.json<IListBody>();
        return body.data.find(item => String(item._hid) === entity._hid.toString())?.fields?.[field.name];
    };

    /** The `defaultInputWidget` of a listed field: a hid string, or the populated widget. */
    const inputWidgetOf = (listed: unknown): unknown =>
        listed && typeof listed === "object" ? (listed as Record<string, unknown>).defaultInputWidget : undefined;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(widget);
        test.addConfiguration({...field, defaultInputWidget: widget._hid});
        test.addConfiguration(entity);
        await test.beforeAll();

        reader = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Entity", ["read"]),
            ContentGenerator.users.permission("Bundle", ["read"]),
            ContentGenerator.users.permission(`Content__${bundle.name}__${entity.name}`, ["read"]),
        ]));

        fastify = Fastify({logger: false});
        fastify.addHook("onRequest", async (request) => {
            request.User = reader;
        });
        routeEntities(fastify);
        await fastify.ready();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await fastify.close();
        await test.afterAll();
    });

    it("populates one level without populateLevel", async () => {
        const listed = await listedField("");
        expect(listed).toMatchObject({_hid: field._hid});
        expect(inputWidgetOf(listed)).toBe(widget._hid);
    });

    it("hands populateLevel=2 to the resolver", async () => {
        expect(inputWidgetOf(await listedField("?populateLevel=2"))).toMatchObject({_hid: widget._hid});
    });

    it("hands populateLevel=0 to the resolver", async () => {
        expect(await listedField("?populateLevel=0")).toBe(field._hid);
    });
});
