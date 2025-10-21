import HerpId, { generateNewId, getSystemId } from "./IdProvider.js";

describe("Tests for IdProvider", () => {

    it("should return a objectid with given creation date", () => {
        const date = new Date('1995-12-17T03:24:00');
        const id = getSystemId("Bundle", date);

        expect(id.getTimestamp()).toEqual(date);
    });


    it("should transform to string", () => {
        const date = new Date();
        const id = generateNewId("Bundle");

        expect(id.toString()).toBe("Bundle." + id.toHexString());
        expect(id.getTimestamp().getDay()).toEqual(date.getDay());
    });


    it("should throw an error when id is incorrect", () => {
        expect(() => {
            new HerpId("Bundle", "absei394832135%");
        }).toThrowError();
    });

    it("should build a instance out ouf given id", () => {
        const id = new HerpId("Bundle", "601821d30336f63709505421");

        expect(id.toHexString()).toBe("601821d30336f63709505421");
        expect(id.getType()).toBe("Bundle");
    });


    it("should build a instance out ouf given id both with type prefix", () => {
        const id = new HerpId("Bundle", "BaseCollection.601821d30336f63709505421");

        expect(id.toHexString()).toBe("601821d30336f63709505421");
        expect(id.getType()).toBe("Bundle");
    });



});