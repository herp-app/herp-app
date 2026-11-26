import type { IDataContextData, IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { loadableReferences, referenceLoadPath, withLoadedReference, withReferenceCache, type ReferenceCache } from "./referenceCache";

/**
 * @file Unit tests of the pure part of the reference cache: where a hid is loaded from, which
 * hids can be loaded, how a loaded record enters the cache, and how the records join the merged data.
 */

const ENTITY = "Entity.6b0530446ace1f78f83d85f6";
const OTHER_ENTITY = "Entity.6b05304453f60e44c3b5be54";
const RECORD = "Content__crm__customers.6b053044e1b73022b9103c58";
const FIELD = "Field__dateOnly.6b053044d42d0b407e89f7d8";

describe("referenceLoadPath", () => {
    it("loads a config record from the path of its type", () => {
        expect(referenceLoadPath(ENTITY)).toBe(`/entities/${ENTITY}`);
    });
    it("loads a content record from its content path", () => {
        expect(referenceLoadPath(RECORD)).toBe(`/content/crm/customers/${RECORD}`);
    });
    it("loads a field of one field type from the fields path, like useContentById", () => {
        expect(referenceLoadPath(FIELD)).toBe(`/fields/${FIELD}`);
    });
    it("loads nothing for a member of a family without a by-id endpoint", () => {
        expect(referenceLoadPath("Version__crm__customers.6b0530446ace1f78f83d85f6")).toBeUndefined();
    });
    it("loads nothing for a text or a type without an endpoint", () => {
        expect(referenceLoadPath("plan")).toBeUndefined();
        // A type with an endpoint, but no hid: the part after the dot is no ObjectId.
        expect(referenceLoadPath("Entity.tasks")).toBeUndefined();
        expect(referenceLoadPath("Nowhere.6b0530446ace1f78f83d85f6")).toBeUndefined();
    });
});

describe("loadableReferences", () => {
    it("keeps each loadable hid once, in order", () => {
        expect(loadableReferences([OTHER_ENTITY, ENTITY, OTHER_ENTITY, FIELD, "plan", RECORD])).toEqual([OTHER_ENTITY, ENTITY, FIELD, RECORD]);
    });
    it("is empty for no hids", () => {
        expect(loadableReferences(undefined)).toEqual([]);
        expect(loadableReferences([])).toEqual([]);
    });
});

describe("withLoadedReference", () => {
    const record = { _hid: ENTITY, name: "tasks" } as unknown as IValues;
    const cache: ReferenceCache = { [ENTITY]: record };

    it("adds a new record and keeps the others", () => {
        const other = { _hid: OTHER_ENTITY } as unknown as IValues;
        const out = withLoadedReference(cache, OTHER_ENTITY, other);
        expect(out).toStrictEqual({ [ENTITY]: record, [OTHER_ENTITY]: other });
        expect(cache).toStrictEqual({ [ENTITY]: record });
    });
    it("replaces a record that was loaded again", () => {
        const fresh = { _hid: ENTITY, name: "tasks v2" } as unknown as IValues;
        expect(withLoadedReference(cache, ENTITY, fresh)).toStrictEqual({ [ENTITY]: fresh });
    });
    it("gives the same cache for the same record, so nothing renders again", () => {
        expect(withLoadedReference(cache, ENTITY, record)).toBe(cache);
    });
});

describe("withReferenceCache", () => {
    const data = { formValues: { values: { _hid: "", entity: ENTITY }, schema: {} } } as unknown as IDataContextData;

    it("leaves the data as it is without loaded records", () => {
        expect(withReferenceCache(data, {})).toBe(data);
    });
    it("adds the loaded records under the references key", () => {
        const out = withReferenceCache(data, { [ENTITY]: { _hid: ENTITY } as unknown as IValues });
        expect(out.formValues).toBe(data.formValues);
        expect(out.references.values).toEqual({ [ENTITY]: { _hid: ENTITY } });
    });
    it("lets a published references entry win over a loaded record of the same hid", () => {
        const published = {
            ...data,
            references: { values: { _hid: "", [ENTITY]: { _hid: ENTITY, name: "published" } }, schema: {} },
        } as unknown as IDataContextData;
        const out = withReferenceCache(published, {
            [ENTITY]: { _hid: ENTITY, name: "loaded" } as unknown as IValues,
            [OTHER_ENTITY]: { _hid: OTHER_ENTITY } as unknown as IValues,
        });
        expect(out.references.values).toEqual({ _hid: "", [ENTITY]: { _hid: ENTITY, name: "published" }, [OTHER_ENTITY]: { _hid: OTHER_ENTITY } });
    });
});
