import axios from "axios";
import Chalk from "chalk";
import Clui from "clui";
import * as asciichart from "asciichart";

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
    requests: number;
    url: string;
    user: string;
    password: string;
    endpoint: string;
}

const penetration = async (args: Args) => {
    const { requests, url, user, password } = args;
    const endpoint = args.endpoint.replace(/^\/+/, '');


    let result: {
        average: number;
        requests: Array<{
            time: number;
        }>;
    } = {
        average: 0,
        requests: [],
    }

    const doing = new Clui.Spinner(`Lets test...`, ['⣾','⣽','⣻','⢿','⡿','⣟','⣯','⣷']);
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

    for (let i = 0; i < requests; i++) {
        try {
            const res = await axios.get(url + "/" + endpoint, {
                headers: {
                    'Authorization': authToken,
                }
            });

            doing.message(`Request ${i}/${requests} in ${res.responseTime}ms       `);

            result.requests.push({
                time: res.responseTime,
            });

        } catch (e) {
            doing.stop();
            console.log(`Could not reach ${url + "/" + endpoint}`);
            return;
        }
    }

    doing.message("done");
    doing.stop();

    const average = result.requests.map(item => item.time).reduce((a, value) => value + a) / result.requests.length;
    const min = [...[], ...result.requests].sort((a, b) => (a.time - b.time))[0].time;
    const max = [...[], ...result.requests].sort((a, b) => (b.time - a.time))[0].time;


    console.log(Chalk.cyan("Results are:"));
    console.log(`Requests to ${Chalk.cyan(url + "/" + endpoint)}`);
    console.log(`Number of requests: ${Chalk.cyan(requests)}`);
    console.log(`Average Time for Requests: ${Chalk.cyan(average)} ms`);
    console.log(`Min Time for Requests: ${Chalk.cyan(min)} ms`);
    console.log(`Max Time for Requests: ${Chalk.cyan(max)} ms`);

    let requestTimes = result.requests.map(item => item.time)
    let chart: Array<number> = [];

    const chunk = Math.round(requestTimes.length / 50);
    for (let i=0 ; i < requestTimes.length; i += chunk) {
        const temparray = requestTimes.slice(i, i+chunk);
        const chunkAverge = temparray.reduce((a, value) => value + a) / temparray.length;

        chart.push(chunkAverge);
        // do whatever
    }


    console.log (asciichart.plot(chart));

}

export default penetration;
