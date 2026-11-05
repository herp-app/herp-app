import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount, IApiKeyPair, RolePermission } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import {
    buildRestApp,
    createAccount,
    hidOf,
    installViaRest,
    signedInject,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";

/**
 * @file A record named at several places of a content read (two reference fields and a list naming
 * the same party, the audit fields naming the same user) is populated at each of them alike, up to
 * populateLevel, on a single read and a list: each place expands the record's own references, and
 * the read mask judges each place on its own, so a role that may read the party but neither its
 * code nor its owner gets every place without them. Before, the record was expanded only where the
 * populate met it first; a later place kept its references as hids, and an owner the role may not
 * read stayed there as a bare hid next to the place where it was omitted.
 */

const BUNDLE = "Bundle.6aeb45e09180dff23cc0da8a";
const PERSON_ENTITY = "Entity.6aeb45e0780b83268a1d2a1d";
const PARTY_ENTITY = "Entity.6aeb45e0f17b971e03f52fde";
const DEAL_ENTITY = "Entity.6aeb45e00803dd3366464f41";
const F = {
    title: "Field__string.6aeb45e011258ed42e4e1c0b",
    code: "Field__string.6aeb45e16da809f359755d36",
    owner: "Field__reference.6aeb45e102248b1bcb1c03aa",
    first: "Field__reference.6aeb45e1c2592248a5b81490",
    second: "Field__reference.6aeb45e16c908e2e97106c11",
    partyItem: "Field__reference.6aeb45e162ad97808c07a10c",
    parties: "Field__multiple.6aeb45e246158f76c1dc5dc3",
};
/** The system fields every content entity carries (audit and soft delete). */
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};
/** The owner's title: a record the restricted role may not read. */
const PERSON_TEXT = "OWNER-PERSON-SECRET";
/** The party's code: a field the restricted role may not read. */
const CODE_TEXT = "PARTY-CODE-SECRET";

const field = (hid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): IValues =>
    ({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });
const party = { type: "Content__repeat__party" };

const CONFIGURATIONS: Array<IValues> = [
    { _hid: BUNDLE, type: "bundle", name: "repeat", label: "Repeat" },
    field(F.title, "title", "string"),
    field(F.code, "code", "string"),
    field(F.owner, "owner", "reference", { reference: { type: "Content__repeat__person" } }),
    field(F.first, "first", "reference", { reference: party }),
    field(F.second, "second", "reference", { reference: party }),
    field(F.partyItem, "party", "reference", { reference: party }),
    field(F.parties, "parties", "multiple", { items: F.partyItem }),
    { _hid: PERSON_ENTITY, type: "entity", bundle: BUNDLE, name: "person", label: "Person", fields: { ...SYSTEM_FIELDS, title: F.title } },
    { _hid: PARTY_ENTITY, type: "entity", bundle: BUNDLE, name: "party", label: "Party", fields: { ...SYSTEM_FIELDS, title: F.title, code: F.code, owner: F.owner } },
    { _hid: DEAL_ENTITY, type: "entity", bundle: BUNDLE, name: "deal", label: "Deal", fields: { ...SYSTEM_FIELDS, title: F.title, first: F.first, second: F.second, parties: F.parties } },
];

describe("Populate on the content API: a record named at several places", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    /** Reads deals and parties without their code, no persons. */
    let restricted: IAccount;
    let personHid: string;
    let partyHid: string;
    let dealHid: string;

    for (const configuration of CONFIGURATIONS) {
        test.addConfiguration(configuration);
    }

    useSameRealmStructuredClone();

    async function create(entity: string, payload: Record<string, unknown>): Promise<string> {
        const created = await signedInject(app, admin.key, "POST", `/api/content/repeat/${entity}`, payload);
        expect({ entity, status: created.statusCode, body: created.statusCode === 200 ? "" : created.body }).toEqual({ entity, status: 200, body: "" });
        return hidOf(created.json<IValues>()._hid);
    }

    /** The deal as a single read and as a list row, both with the given query. */
    async function dealAs(key: IApiKeyPair, query: string): Promise<{ reads: Array<IValues>; bodies: string }> {
        const single = await signedInject(app, key, "GET", `/api/content/repeat/deal/${dealHid}?${query}`);
        const list = await signedInject(app, key, "GET", `/api/content/repeat/deal?${query}`);
        expect(single.statusCode).toBe(200);
        expect(list.statusCode).toBe(200);
        const listed = list.json<{ data: Array<IValues> }>().data.find((row) => hidOf(row._hid) === dealHid);
        expect(listed).toBeDefined();
        return { reads: [single.json<IValues>(), listed as IValues], bodies: single.body + list.body };
    }

    /** The three places that name the party: two reference fields and the list's entry. */
    const placesOf = (deal: IValues): Array<IValues> => [deal.first as IValues, deal.second as IValues, (deal.parties as Array<IValues>)[0]];

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();

        ({ admin } = await installViaRest(app));
        const permissions: Array<RolePermission> = [
            { label: "deals", type: "allow", schema: "Content__repeat__deal", actions: ["read"] },
            { label: "parties", type: "allow", schema: "Content__repeat__party", actions: ["read"] },
            { label: "no party code", type: "disallow", schema: "Content__repeat__party", actions: ["read"], fields: ["code"] },
        ];
        const role = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title: "partiesWithoutCode", type: "custom", permissions });
        expect(role.statusCode).toBe(200);
        restricted = await createAccount("restricted", [hidOf(role.json<IValues>()._hid)], admin.hid);

        personHid = await create("person", { title: PERSON_TEXT });
        partyHid = await create("party", { title: "Party", code: CODE_TEXT, owner: personHid });
        dealHid = await create("deal", { title: "Deal", first: partyHid, second: partyHid, parties: [partyHid] });
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("lets the restricted role read the deal and the party, not the owner", async () => {
        expect((await signedInject(app, restricted.key, "GET", `/api/content/repeat/deal/${dealHid}`)).statusCode).toBe(200);
        expect((await signedInject(app, restricted.key, "GET", `/api/content/repeat/party/${partyHid}`)).statusCode).toBe(200);
        expect((await signedInject(app, restricted.key, "GET", `/api/content/repeat/person/${personHid}`)).statusCode).toBe(403);
    });

    it("expands the party at every place that names it, at populateLevel 2", async () => {
        const { reads } = await dealAs(admin.key, "populateLevel=2");
        for (const deal of reads) {
            const places = placesOf(deal);
            for (const place of places) {
                expect(place).toEqual(expect.objectContaining({
                    _hid: partyHid,
                    code: CODE_TEXT,
                    owner: expect.objectContaining({ _hid: personHid, title: PERSON_TEXT }),
                }));
            }
            expect(places[1]).toEqual(places[0]);
            expect(places[2]).toEqual(places[0]);
        }
    });

    it("expands the user both audit fields name at both places", async () => {
        const { reads } = await dealAs(admin.key, "populateLevel=2");
        for (const deal of reads) {
            const createdBy = deal.createdBy as IValues;
            const updatedBy = deal.updatedBy as IValues;
            expect(hidOf(createdBy._hid)).toBe(admin.hid);
            expect(hidOf(updatedBy._hid)).toBe(admin.hid);
            // The user's own references are populated at both places, not only at the first.
            expect((createdBy.roles as Array<unknown>).every((role) => typeof role === "object")).toBe(true);
            expect(updatedBy.roles).toEqual(createdBy.roles);
        }
    });

    it("masks every place alike for a role that may read the party but neither its code nor its owner", async () => {
        const { reads, bodies } = await dealAs(restricted.key, "populateLevel=2");
        expect(bodies).not.toContain(CODE_TEXT);
        expect(bodies).not.toContain(PERSON_TEXT);
        for (const deal of reads) {
            const places = placesOf(deal);
            for (const place of places) {
                expect(place._hid).toBe(partyHid);
                expect(place.title).toBe("Party");
                expect(place.code).toBeUndefined();
                // The owner is populated at every place, and goes at every place: never a bare hid at one of them.
                expect(place.owner).toBeUndefined();
            }
            expect(places[1]).toEqual(places[0]);
            expect(places[2]).toEqual(places[0]);
        }
    });
});
