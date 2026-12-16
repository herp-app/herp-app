import { IListResponse, IUser } from "herp-types";
import HerpRestApi from "./HerpRestApi.js";

/**
 * @file Integration specs of the signed REST client (generic get, create, update, delete)
 * against a running local herp api on localhost:5050. The api key and secret come from the environment, never from the code:
 * set HERP_CONNECT_TEST_API_KEY and HERP_CONNECT_TEST_API_SECRET to an api key of the local
 * installation. Without them the specs are skipped.
 */

const apiKey = process.env.HERP_CONNECT_TEST_API_KEY;
const apiSecret = process.env.HERP_CONNECT_TEST_API_SECRET;
const describeWithServer = apiKey && apiSecret ? describe : describe.skip;

interface ITestContent {
    _hid: string,
    name: string, 
    price: {
        percentage?: number, 
        fixAmount?: number
    }
};

describeWithServer("Connect to herp server", () => {

    const connectionDetails = {
        apiKey: apiKey ?? "",
        apiSecret: apiSecret ?? "",
        host: "http://localhost",
        port: 5050,
        routePrefix: "/api",
    };

    
    describe("generic get endpoint", () => {
        it("should get data from an endpoint", async () => {
            const connector = new HerpRestApi(connectionDetails);
    
            const result = await connector.get<{user: IUser}>("/users/info");
                    
            expect(result.data.user.username).toBe("jhoffmann");
        });
    
    
        it("should get all users", async () => {
            const connector = new HerpRestApi(connectionDetails);
    
            const result = await connector.get<IListResponse<IUser>>("/content/Bundle.60225c7f7b6d3248e45a5f00/users");
            
            expect(result.data.length).toBeGreaterThan(1);
        });
    
        it("should get a specific User", async () => {
            const connector = new HerpRestApi(connectionDetails);
            
            const result = await connector.get<IUser>("/content/Bundle.60225c7f7b6d3248e45a5f00/users/Content__system__users.62fdfc72f03c9f6631ad86cf");
            expect(result.data.email).toBe("user@example.com");
        });
    });


    describe("Create Update Delete", () => {

        it("should create a content and delete", async () => {
            const connector = new HerpRestApi(connectionDetails);
    
            const result = await connector.post<ITestContent>(`/content/ordermanagement/calculationMargin`, {
                name: "Test",
                price: {
                    fixAmount: 10,
                },
            });

            expect(result.data.name).toBe("Test");
        });
        
        it("should update a content", async () => {
            const connector = new HerpRestApi(connectionDetails);
    
            // const content = await connector.get(contentId);
            const result = await connector.post<ITestContent>(`/content/ordermanagement/calculationMargin`, {
                name: "Test",
                price: {
                    fixAmount: 10,
                },
            });

            const updated = await connector.put<ITestContent>(`/content/ordermanagement/calculationMargin/${result.data._hid}`, {
                price: { fixAmount: 20 }
            });

        
            
            expect(updated.data.name).toBe("Test");
            expect(updated.data.price.fixAmount).toBe(20);
        });
    });


})