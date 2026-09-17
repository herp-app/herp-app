import Resolver, { hidsOfEventPayload } from "./Resolver.js";


describe("Resolver", () => {

    beforeEach(() => {
        Resolver.clearCache();
    });


    describe("primeCache + resolve", () => {
        it("returns a previously primed BaseCollection by hid without hitting any app", async () => {
            const fakeHid = "Entity.aaaaaaaaaaaaaaaaaaaaaaaa";
            const fakeBC = {
                _hid: fakeHid,
                cloneValues: () => ({ _hid: fakeHid, name: "fake" }),
                values: { _hid: fakeHid, name: "fake" },
                schema: { name: "Entity" } as any,
            };
            await Resolver.primeCache(fakeHid, fakeBC as any);
            const resolved = await Resolver.resolve("Entity", fakeHid);
            expect(resolved).toBe(fakeBC);
        });

        it("does not overwrite an existing cache entry on primeCache", async () => {
            const fakeHid = "Form.bbbbbbbbbbbbbbbbbbbbbbbb";
            const first = { _hid: fakeHid, cloneValues: () => ({}), values: {}, schema: { name: "Form" } as any };
            const second = { _hid: fakeHid, cloneValues: () => ({}), values: {}, schema: { name: "Form" } as any };

            await Resolver.primeCache(fakeHid, first as any);
            await Resolver.primeCache(fakeHid, second as any);

            const resolved = await Resolver.resolve("Form", fakeHid);
            expect(resolved).toBe(first);
        });
    });


    describe("invalidate", () => {
        it("drops the cache entry so subsequent resolve has to refetch", async () => {
            const fakeHid = "View.cccccccccccccccccccccccc";
            const first = { _hid: fakeHid, cloneValues: () => ({}), values: {}, schema: { name: "View" } as any };
            await Resolver.primeCache(fakeHid, first as any);
            expect(await Resolver.resolve("View", fakeHid)).toBe(first);

            Resolver.invalidate(fakeHid);

            const second = { _hid: fakeHid, cloneValues: () => ({}), values: {}, schema: { name: "View" } as any };
            await Resolver.primeCache(fakeHid, second as any);
            expect(await Resolver.resolve("View", fakeHid)).toBe(second);
        });
    });


    describe("hidsOfEventPayload", () => {
        it("names the record of a content write, whose data slot holds the documents", () => {
            const hid = "Content__ordermanagement__calculation.dddddddddddddddddddddddd";
            expect(hidsOfEventPayload({ content: hid, data: { before: { _hid: hid }, after: { _hid: hid } } })).toEqual([hid]);
        });

        it("still takes a hid an older emitter puts into the data slot", () => {
            expect(hidsOfEventPayload({ data: "FormCollaboration.eeeeeeeeeeeeeeeeeeeeeeee" })).toEqual(["FormCollaboration.eeeeeeeeeeeeeeeeeeeeeeee"]);
            expect(hidsOfEventPayload({ content: "A.1", data: "A.1" })).toEqual(["A.1"]);
            expect(hidsOfEventPayload(undefined)).toEqual([]);
            expect(hidsOfEventPayload({ content: "", data: { after: {} } })).toEqual([]);
        });
    });


    describe("resolveOptional", () => {
        it("returns undefined instead of throwing on unknown hid prefix", async () => {
            const result = await Resolver.resolveOptional("Entity", "NotARealType.0000000000000000aaaaaaaa");
            expect(result).toBeUndefined();
        });
    });

});
