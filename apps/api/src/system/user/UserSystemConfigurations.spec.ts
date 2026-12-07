import type { IValues } from "../fields/BaseCollection.js";
import type { IUser } from "./User.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import FieldService from "../fields/FieldService.js";
import ValidationError from "../schemas/ValidationError.js";

/**
 * @file Pins the time zone field of the user (UserSystemConfigurations). The users entity must hold
 * it under the key `timezone`. EntityService.init drops an entity without a word when one of its
 * fields is missing, so this spec is the guard for a field defined after the entity. The field takes
 * its items from the list `timezones` like the tenant's field and has no default, because empty
 * means the zone of the tenant. Both user forms place it after the language, in the same column.
 */

const TIMEZONE_FIELD = "Field__enumeration.6b04b7f051571535a1f56efa";
const LANGUAGE_FIELD = "Field__enumeration.60744674d910fa1620a17eb7";
const USERS_FORM = "Form.6135e6083239bb6ee38142c8";
const PROFILE_FORM = "Form.6acdd5204fe4aa0578ddd6aa";

/** The part of a form configuration that places its fields. */
interface IFormSlots {
    layouts: Array<{ slots: Array<{ _hid: string; slotId?: string; element: { field?: { fieldReference?: string } } }> }>;
}

function slotsOf(formHid: string): IFormSlots["layouts"][number]["slots"] {
    const form = SystemConfigurationService.getInstance().getConfigurationsByType("form")
        .find((entry) => entry.configuration._hid === formHid)?.configuration as unknown as IFormSlots | undefined;
    return (form?.layouts ?? []).flatMap((layout) => layout.slots);
}

function fieldOf(hid: string): IValues | undefined {
    return FieldService.getInstance().getFields().data.find((field) => field._hid.toString() === hid)?.cloneValues();
}

describe("UserSystemConfigurations: the user's time zone", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("puts the field into the users entity under the key timezone", () => {
        const users = EntityService.getInstance().getEntityByName("system", "users");
        expect(users).toBeDefined();
        expect(String(users?.fields.timezone)).toBe(TIMEZONE_FIELD);
        // The other fields are still there, the entity did not fall apart.
        expect(String(users?.fields.language)).toBe(LANGUAGE_FIELD);
    });

    it("takes the zones from the list timezones like the tenant, optional and without a default", () => {
        const field = fieldOf(TIMEZONE_FIELD);
        expect(field).toBeDefined();
        expect(field?.name).toBe("userTimezone");
        expect(field?.fieldType).toBe("enumeration");
        expect(field?.optional).toBe(true);
        expect(field?.options).toEqual({ itemsSource: "timezones" });
        expect(field).not.toHaveProperty("defaultValue");
        expect(field?.label).toBe("Timezone");
        expect(field?.description).toBe("Empty means the time zone of the tenant.");
    });

    it("stores a known zone, refuses an unknown one and fills in none on create", () => {
        const schema = ContentService.getInstance().getContentSchemaByName("system", "users");
        const stored = schema.build({ ...ContentGenerator.users.user(), timezone: "Europe/Berlin" });
        expect(stored.values.timezone).toBe("Europe/Berlin");

        expect(() => schema.build({ ...ContentGenerator.users.user(), timezone: "Mars/Olympus_Mons" })).toThrow(ValidationError);

        const withoutZone = schema.build({ ...ContentGenerator.users.user() });
        expect(withoutZone.values.timezone ?? null).toBeNull();
    });

    it("carries the zone on the loaded user", () => {
        expect(test.createUser({ ...ContentGenerator.users.user(), timezone: "Asia/Tokyo" }).timezone).toBe("Asia/Tokyo");
        expect(test.createUser(ContentGenerator.users.user()).timezone).toBeUndefined();
        // A cleared field is stored as null, the user then has no zone of their own.
        const cleared = { ...ContentGenerator.users.user(), timezone: null } as unknown as IUser;
        expect(test.createUser(cleared).timezone).toBeUndefined();
    });

    it.each([
        ["the admin user form", USERS_FORM, "Item.6b04b7f09f1633dbd5e43521"],
        ["the profile form", PROFILE_FORM, "Item.6b04b7f08d301b383b62e97f"],
    ])("places the field in %s right after the language", (_name, formHid, itemHid) => {
        const slots = slotsOf(formHid);
        const language = slots.findIndex((slot) => slot.element.field?.fieldReference === LANGUAGE_FIELD);
        const timezone = slots.findIndex((slot) => slot.element.field?.fieldReference === TIMEZONE_FIELD);
        expect(language).toBeGreaterThanOrEqual(0);
        expect(timezone).toBe(language + 1);
        expect(slots[timezone]?._hid).toBe(itemHid);
        // Same column as the language, so the field does not jump to another column.
        expect(slots[language]?.slotId).toBe("middle");
        expect(slots[timezone]?.slotId).toBe(slots[language]?.slotId);
    });
});
