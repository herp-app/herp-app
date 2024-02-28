import axios from "axios";
import Chalk from "chalk";
import Clui from "clui";
import * as asciichart from "asciichart";
import { ISchema, IValues } from "./IHerpTypes";
import * as Faker from "faker";

declare module 'axios' {
    interface AxiosRequestConfig {
      meta?: {
        requestStartedAt: number;
      };
    }

    interface AxiosResponse {
        responseTime: number;
    }
}


axios.interceptors.request.use( x => {
    if (x.meta) {
        x.meta.requestStartedAt = new Date().getTime();
        return x;
    }

    x.meta = {
        requestStartedAt: new Date().getTime(),
    };
    return x;
})

axios.interceptors.response.use( x => {
        if (x.config.meta) {
            x.responseTime = new Date().getTime() - x.config?.meta.requestStartedAt;
        }
        return x;
    },
    // Handle 4xx & 5xx responses
    x => {
        x.responseTime = new Date().getTime() - x.config.meta.requestStartedAt;
        throw x;
    }
)


type Args = {
    user: string;
    password: string;
    entityHid: string;
    number: number;
    url: string;
}

const fakeContent = async (args: Args) => {
    const { url, user, password, entityHid, number } = args;

    let result: {
        average: number;
        requests: Array<{
            time: number;
        }>;
    } = {
        average: 0,
        requests: [],
    }

    const doing = new Clui.Spinner(`Lets create some content...`, ['⣾','⣽','⣻','⢿','⡿','⣟','⣯','⣷']);

    doing.start();

    // Authenticate 
    let authToken: string;
    try {
        const response = await axios.post(url + "/users/login",
            {email: user, password: password},
            {
                headers: {
                    "Content-Type": "application/json; charset=utf-8",
                },
            }
        );

        authToken = "Bearer " + response.data.token;
    } catch (e) {
        console.log(Chalk.red(`Could not login with given credentials`, e));
        return;
    }

    // Getting the schema
    doing.message("Fetch entity to get the data structure");
    const entity = await axios.get(url + `/entities/${entityHid}`, {
        headers: {
            'Authorization': authToken,
        }
    });
    const endpoint = `content/${entity.data.bundle}/${entity.data.name}`;

    

    const fieldRunner = async (schema: ISchema): Promise<IValues> => {
        let values: IValues = {};
        for (const [fieldName, field] of Object.entries(schema)) {

            // excluded fields for generation
            if(["createdBy", "createdAt", "updatedBy", "updatedAt", "deleted"].indexOf(fieldName) >= 0) {
                continue;
            }


            // Special MultiPolygon Field
            if (field._hid === "Field__document.6124cdf88d5d79e77305ae2f") {
                const boundLong = [
                    Number(Faker.address.longitude(14.564896, 6.42345)),
                    Number(Faker.address.longitude(14.564896, 6.42345)),
                ].sort((a,b) => a < b ? -1 : 1);
                const boundLat = [
                    Number(Faker.address.latitude(54.702332, 47.42689)),
                    Number(Faker.address.latitude(54.702332, 47.42689)),
                ].sort((a,b) => a < b ? -1 : 1);

                // create a triangle
                const layer = [];
                for (let i = 0; i < 3; i++) {
                    layer.push([
                        Number(Faker.address.longitude(boundLong[1], boundLong[0])),
                        Number(Faker.address.latitude(boundLat[1], boundLat[0])),
                    ])
                };

                const multiPolygon = {
                    type: "MultiPolygon",
                    coordinates: [
                        [
                            layer
                        ]
                    ]
                }
                values[fieldName] = multiPolygon;
                continue;
            }

            // Randomly decide to fill optional fields
            // if (field.optional) {
            //     if (Faker.datatype.boolean()) {
            //         continue;
            //     }
            // }

            // All field types
            switch (field.fieldType) {
                case "password":
                    values[fieldName] = Faker.internet.password();
                    break;
                case "boolean":
                    values[fieldName] = Faker.datatype.boolean();
                    break;
                case "number":
                    values[fieldName] = Faker.datatype.number();
                    break;
                case "multiple":
                    let multipleData: Array<any> = [];
                    if (field.items) {
                        const min = field.options?.min ? field.options.min : 0;
                        const max = field.options?.max ? field.options.max : 10;
                        for(let i = 0; i < Faker.datatype.number({min, max}); i++) {
                            multipleData.push((await fieldRunner({item: field.items})).item);
                        }
                    }
                    values[fieldName] = multipleData;
                    break;

                case "document":
                    if (field.fields) {
                        values[fieldName] = await fieldRunner(field.fields);
                    }
                    break;

                case "reference":
                    if (field.reference) {
                        const [, bundleName, entityName] = field.reference.type.split("__");
                        const contents = await axios.get(url + `/content/${bundleName}/${entityName}`, {
                            headers: {
                                'Authorization': authToken,
                            }
                        });
                        const indexToSelect = Faker.datatype.number({min: 0, max: contents.data.data.length -1});
                        values[fieldName] = contents.data.data[indexToSelect]._hid;
                    }
                    break;

                case "serial":
                    break;

                default:
                    if (["title", "label"].indexOf(field.name) >= 0) {
                        values[fieldName] = Faker.lorem.slug();
                        break;
                    }
                    values[fieldName] = Faker.lorem.sentence();
            }
        }

        return values;
    }


    for (let i = 0; i < number; i++) {
        doing.message(`Generating Content (${i} / ${number})`);
        const populateData = await fieldRunner(entity.data.fields as ISchema);
        try {

            const res = await axios.post(url + `/` + endpoint, 
            populateData,
            {
                headers: {
                    'Authorization': authToken,
                    "Content-Type": "application/json; charset=utf-8",
                }
            });

            doing.message(`Request ${i}/${number} in ${res.responseTime}ms       `);

            result.requests.push({
                time: res.responseTime,
            });

        } catch (e: any) {
            console.log("Error", e.response.data, "on data", populateData);
            continue;
        }
    }

    doing.message("done");
    doing.stop();

    const average = result.requests.map(item => item.time).reduce((a, value) => value + a) / result.requests.length;
    const min = [...[], ...result.requests].sort((a, b) => (a.time - b.time))[0].time;
    const max = [...[], ...result.requests].sort((a, b) => (b.time - a.time))[0].time;


    console.log(Chalk.cyan("Results are:"));
    console.log(`Requests to ${Chalk.cyan(url + "/" + endpoint)}`);
    console.log(`Number of requests: ${Chalk.cyan(number)}`);
    console.log(`Average Time for Requests: ${Chalk.cyan(average)} ms`);
    console.log(`Min Time for Requests: ${Chalk.cyan(min)} ms`);
    console.log(`Max Time for Requests: ${Chalk.cyan(max)} ms`);

    // let requestTimes = result.requests.map(item => item.time)
    // let chart: Array<number> = [];

    // const chunk = Math.round(requestTimes.length / 50);
    // for (let i=0 ; i < requestTimes.length; i += chunk) {
    //     const temparray = requestTimes.slice(i, i+chunk);
    //     const chunkAverge = temparray.reduce((a, value) => value + a) / temparray.length;

    //     chart.push(chunkAverge);
    //     // do whatever
    // }


    // console.log (asciichart.plot(chart));

}

export default fakeContent;
