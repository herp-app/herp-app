import { IListResponse, IUser, IValues } from "herp-types";
import HerpConnect from "./HerpConnect";
import BaseCollection from "./BaseCollection";

interface ITestContent extends IValues {
    _hid: string,
    name: string, 
    price: {
        percentage?: number, 
        fixAmount?: number
    }
};

describe("Connect to herp server", () => {

    const connectionDetails = {
        apiKey: "removed",
        apiSecret: "removed",
        host: "http://localhost",
        port: 5050,
        routePrefix: "/api",
    };


    describe("get a raw list of content", () => {
    
        it("should get all users", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.listRaw<IUser>("Bundle.60225c7f7b6d3248e45a5f00", "users");
            
            expect(result.data).toHaveLength(14);
        });
    
        it("should get all users but skip and limit", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.listRaw<IUser>("Bundle.60225c7f7b6d3248e45a5f00", "users", {limit: 2, skip: 2});
            
            expect(result.data).toHaveLength(2);
            expect(result.data[0].realName).toBe("Emine Cinar");
        });
    
    
        it("should get all users but with filter", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.listRaw<IUser>("Bundle.60225c7f7b6d3248e45a5f00", "users", {filter: JSON.stringify({_hid: "", fields: {email: {$eq: "j.hoffmann@example.com"}}})});
            
            expect(result.data).toHaveLength(1);
            expect(result.data[0].realName).toBe("Johannes Hoffmann");
        });
    
    
        it("should get all users but with sort", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.listRaw<IUser>("Bundle.60225c7f7b6d3248e45a5f00", "users", {sort: JSON.stringify({email: 1})});
            
            expect(result.data).toHaveLength(14);
            expect(result.data[0].email).toBe("ben@example.com");
        });
    });

    describe("Raw Create Update Delete", () => {

        it("should create a content and delete", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.createRaw<ITestContent>("ordermanagement", "calculationMargin", {
                name: "Test",
                price: {
                    fixAmount: 10,
                },
            });

            await connector.content.deleteRaw(result._hid);

            const foundAgain = await connector.content.getRaw<ITestContent & {deleted?: boolean}>(result._hid);


            expect(result.name).toBe("Test");
            expect(foundAgain.deleted).toBeDefined();
        });
        
        it("should update a content", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            // const content = await connector.get(contentId);
            const result = await connector.content.createRaw<ITestContent>("ordermanagement", "calculationMargin", {
                name: "Test",
                price: {
                    fixAmount: 10,
                },
            });

            const updated = await connector.content.updateRaw<ITestContent>(result._hid, {
                price: { fixAmount: 20 }
            });

        
            
            expect(updated.name).toBe("Test");
            expect(updated.price.fixAmount).toBe(20);
        });
    });


    describe("List Create Update Delete with BaseCollections", () => {

        it("should get a List", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.list<ITestContent>("ordermanagement", "calculationMargin");

            expect(result.data[0]).toBeInstanceOf(BaseCollection);
        });

        it("should create a content and delete", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.create<ITestContent>("ordermanagement", "calculationMargin", {
                name: "Test",
                price: {
                    fixAmount: 10,
                },
            });

            await result.delete();

            const foundAgain = await connector.content.get<ITestContent & {deleted?: boolean}>(result.hid);


            expect(result.values.name).toBe("Test");
            expect(foundAgain.values.deleted).toBeDefined();
        });
        
        it("should update a content", async () => {
            const connector = new HerpConnect(connectionDetails);

            const result = await connector.content.create<ITestContent>("ordermanagement", "calculationMargin", {
                name: "Test",
                price: {
                    fixAmount: 10,
                },
            });

            result.values = {
                price: { fixAmount: 20 }
            };

            await result.save();
            
            expect(result.values.name).toBe("Test");
            expect(result.values.price.fixAmount).toBe(20);
        });

        it ("Should cleanup", async () => {
            const connector = new HerpConnect(connectionDetails);
    
            const result = await connector.content.list<ITestContent>("ordermanagement", "calculationMargin", {filter: JSON.stringify({_hid: "", fields: {name: {$eq: "Test"}}})});
            for (const item of result.data) {
                await item.delete();
            }
        })
    });


})