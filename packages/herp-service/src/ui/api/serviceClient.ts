import axios, { type AxiosInstance, type AxiosRequestConfig } from "axios";

type MintResponse = { token: string };

export function createServiceApi(serviceName: string): AxiosInstance {
  const api = axios.create({
    baseURL: `/services/${serviceName}/api`,
    withCredentials: true,
  });

  let embeddedToken: string | null = null;
  let refreshInFlight: Promise<string> | null = null;

  async function mintEmbeddedToken(): Promise<string> {
    const res = await axios.post<MintResponse>(
      `/api/services/${serviceName}/embedded-token`,
      {},
      { withCredentials: true }
    );
    embeddedToken = res.data.token;
    return embeddedToken;
  }

  api.interceptors.request.use(async (config) => {
    if (!embeddedToken) {
      embeddedToken = await mintEmbeddedToken();
    }

    // config.headers ??= {};
    config.headers.Authorization = `Bearer ${embeddedToken}`;
    return config;
  });

  api.interceptors.response.use(
    (r) => r,
    async (error) => {
      const status = error?.response?.status;
      const original: AxiosRequestConfig & { __retried?: boolean } = error.config;

      if (status === 401 && !original.__retried) {
        original.__retried = true;

        refreshInFlight =
          refreshInFlight ??
          mintEmbeddedToken().finally(() => {
            refreshInFlight = null;
          });

        const newToken = await refreshInFlight;
        original.headers ??= {};
        original.headers.Authorization = `Bearer ${newToken}`;

        return api.request(original);
      }

      throw error;
    }
  );

  return api;
}
