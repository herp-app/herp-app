export interface IConfig {
    backend_uri: string;
    wss_uri: string;
    graphQlEndpoint: string;
    token: string;
}

// @ts-ignore
const loadedConfig = window.CONFIGURATION && window.CONFIGURATION !== "<%= CONFIGURATION %>" ? JSON.parse(decodeURI(window.CONFIGURATION)) : {};

export const Config: IConfig = {
    ...{
        backend_uri: "http://localhost:5050/api",
        wss_uri: "http://localhost:5050",
        graphQlEndpoint: "/graphql",
        token: (localStorage.getItem("authToken")) ? String(localStorage.getItem("authToken")) : "",
    },
    ...loadedConfig,
}


export default Config;