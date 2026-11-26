import type { IValues } from "../system/fields/BaseCollection.js";
import type { IView } from "../system/views/View.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import DisplayService from "../system/displays/DisplayService.js";
import FormService from "../system/forms/FormService.js";
import LayoutService from "../system/layout/LayoutService.js";
import MenuService from "../system/menu/MenuService.js";
import ViewService from "../system/views/ViewService.js";
import ViewResolver from "./ViewResolver.js";

/**
 * @file A calendar view keeps the typed hids of its time fields when it is saved
 * (Field__dateRange.<hex>, never Field.<hex>). A view read gives the calendar its time fields and
 * its colour field as objects, so the web reads their keys and types. A field of another type is
 * refused on save and never rewritten. Both kinds of the time block work: one dateRange field or
 * single date fields.
 */

const BUNDLE = "Bundle.6b069db59bea60cd69f22487";
const APPOINTMENT = "Entity.6b069db51e0355b2463c621e";
const F_WHEN = "Field__dateRange.6b069db5a87f55bb01c49013";
const F_STARTS = "Field__date.6b069db6d85289e6e1dd0a85";
const F_ENDS = "Field__date.6b069db6cc33de76d9a29b92";
const F_ALL_DAY = "Field__boolean.6b069db676a6422268461285";
const F_STATUS = "Field__enumeration.6b069db6597d5511bb6cd1f7";
const F_TITLE = "Field__string.6b069db7a0fe3f8181b0c146";
const DISPLAY = "Display.6b069db70e4695e67b2400ff";
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};

describe("ViewResolver: a calendar view", () => {
    const test = new TestSetup();
    const user = () => test.createUser(ContentGenerator.users.user());

    const field = (hid: string, name: string, fieldType: string, extra: IValues = {}): void =>
        test.addConfiguration({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });

    test.addConfiguration({ _hid: BUNDLE, type: "bundle", name: "agenda", label: "Agenda" });
    field(F_WHEN, "when", "dateRange");
    field(F_STARTS, "startsAt", "date");
    field(F_ENDS, "endsAt", "date");
    field(F_ALL_DAY, "wholeDay", "boolean");
    field(F_STATUS, "status", "enumeration", { items: { planned: "Planned", confirmed: "Confirmed" } });
    field(F_TITLE, "title", "string");
    test.addConfiguration({
        _hid: APPOINTMENT, type: "entity", bundle: BUNDLE, name: "appointment", label: "Appointment", disableTenantScope: true,
        fields: { ...SYSTEM_FIELDS, when: F_WHEN, startsAt: F_STARTS, endsAt: F_ENDS, wholeDay: F_ALL_DAY, status: F_STATUS, title: F_TITLE },
    });

    let rangeView = "";
    let fieldsView = "";

    const create = (name: string, calendar: IValues) => ViewResolver.getInstance().createView({
        type: "view",
        bundle: BUNDLE,
        name,
        label: name,
        entity: APPOINTMENT,
        viewType: { calendar },
    } as IView, user());

    beforeAll(async () => {
        await test.beforeAll();
        test.configurations.push({ _hid: DISPLAY, type: "display", bundle: BUNDLE, name: "appointmentEntry", label: "Appointment entry", entity: APPOINTMENT });
        await LayoutService.getInstance().init();
        await DisplayService.getInstance().init();
        await MenuService.getInstance().init();
        await FormService.getInstance().init();
        await ViewService.getInstance().init();

        rangeView = String((await create("appointmentCalendar", {
            time: { range: { field: F_WHEN } },
            title: "{{context(referencedContent:/title)}}",
            display: DISPLAY,
            color: { field: F_STATUS },
            modes: ["week", "month"],
            defaultMode: "month",
            dayStartHour: 8,
            dayEndHour: 18,
        }))._hid);
        fieldsView = String((await create("appointmentFieldsCalendar", {
            time: { fields: { start: F_STARTS, end: F_ENDS, defaultDuration: 30, allDay: F_ALL_DAY } },
            color: { token: "teal" },
        }))._hid);
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    const read = async (hid: string): Promise<IValues> => {
        const view = await ViewResolver.getInstance().getViewById(hid, user());
        expect(view).toBeDefined();
        return (view?.viewType as IValues).calendar as IValues;
    };

    it("stores the typed hids of its fields unchanged", () => {
        const range = ViewService.getInstance().getViewById(rangeView).values.viewType.calendar;
        const fields = ViewService.getInstance().getViewById(fieldsView).values.viewType.calendar;

        expect(range?.time).toEqual({ range: { field: F_WHEN } });
        expect(range?.color).toEqual({ field: F_STATUS });
        expect(fields?.time).toEqual({ fields: { start: F_STARTS, end: F_ENDS, defaultDuration: 30, allDay: F_ALL_DAY } });
    });

    it("gives the dateRange field and the colour field as objects", async () => {
        const calendar = await read(rangeView);
        const time = calendar.time as { range: { field: IValues } };

        expect(time.range.field).toEqual(expect.objectContaining({ _hid: F_WHEN, name: "when", fieldType: "dateRange" }));
        expect((calendar.color as IValues).field).toEqual(expect.objectContaining({ _hid: F_STATUS, name: "status", fieldType: "enumeration" }));
    });

    it("gives the single date fields as objects and keeps the default duration", async () => {
        const time = (await read(fieldsView)).time as { fields: Record<string, IValues | number> };

        expect(time.fields.start).toEqual(expect.objectContaining({ _hid: F_STARTS, name: "startsAt", fieldType: "date" }));
        expect(time.fields.end).toEqual(expect.objectContaining({ _hid: F_ENDS, name: "endsAt", fieldType: "date" }));
        expect(time.fields.allDay).toEqual(expect.objectContaining({ _hid: F_ALL_DAY, name: "wholeDay", fieldType: "boolean" }));
        expect(time.fields.defaultDuration).toBe(30);
    });

    it("keeps the title, the colour token, the modes and the visible hours", async () => {
        const calendar = await read(rangeView);

        expect(calendar).toMatchObject({ title: "{{context(referencedContent:/title)}}", modes: ["week", "month"], defaultMode: "month", dayStartHour: 8, dayEndHour: 18 });
        expect((await read(fieldsView)).color).toEqual({ token: "teal" });
    });

    it("refuses a range field of another type on save and keeps the stored one", async () => {
        const stored = ViewService.getInstance().getViewById(rangeView).values.viewType.calendar;
        const next = { ...stored, time: { range: { field: F_STARTS } } };

        await expect(ViewResolver.getInstance().updateView(rangeView, { viewType: { calendar: next } } as unknown as IView, user()))
            .rejects.toThrow();
        expect(ViewService.getInstance().getViewById(rangeView).values.viewType.calendar?.time).toEqual({ range: { field: F_WHEN } });
    });

    it("refuses a new calendar view with a start field that is no date", async () => {
        await expect(create("appointmentWrongStart", { time: { fields: { start: F_TITLE } } })).rejects.toThrow();
    });
});
