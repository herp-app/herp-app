import { existsSync } from "fs";
import { fileURLToPath } from "node:url";

/**
 * @file this file initiates the nconf module that will hold configurations for the server.
 *  The order is:
 *  #1 Set values via env variables
 *  #2 Set missing values via args
 *  #3 Set all missing values with the default config file
 *  #4 Set missing values via a custom config file.
 * 
 */

import nconf from "nconf";
import * as path from "path";

// #1 load env
nconf.env("__");

// #2 load args
nconf.argv();

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// #3 load default configurations
nconf.file(path.join(__dirname, `default.json`));

// #4 load configuration file based on env
const env = process.env.NODE_ENV ? process.env.NODE_ENV : "dev";
const configPath = path.join(__dirname, `../../serverconfig/config.${env}.json`);
if (existsSync(configPath)) {
  nconf.file(configPath);
}



export interface IServerConfigurations {
  port: number;
  plugins: Array<string>;
  jwtSecret: string;
  jwtAccessExpiration: number; // in seconds
  jwtRefreshExpiration: number; // in seconds
  cors?: Array<string> | string | boolean;
  routePrefix: string;
  consoleLogging: boolean;
  version?: number;
  logDir?: string;
  /** When true, the API server proxies the UI to the Vite dev server instead of
   *  serving from build/. Independent from NODE_ENV so multiple env profiles
   *  can opt in/out individually. */
  dev?: boolean;
}

export interface IAppConfigurations {
    notifications?: {
        /** Days a soft-deleted (dismissed) notification is kept before it is
         *  hard-deleted by the retention job. Default 7. */
        retentionDays?: number;
    };
    workflows?: {
        /** Days a finished workflow job (done/failed/cancelled/compensated)
         *  is kept before the retention job hard-deletes it. Default 30. */
        jobRetentionDays?: number;
    };
  }

export interface IDataConfiguration {
  main: string;
  versions?: string;
  drafts?: string;
}

export interface ISearchConfiguration {
  /** Meilisearch host URL. When empty/unset the in-memory fallback engine is used. */
  host?: string;
  /** Meilisearch API key. */
  apiKey?: string;
}

export interface IConfigurationManagement {
  path: string;
}

export type ContainerRuntimeProvider = "docker" | "none";

export interface IContainerRuntimeConfiguration {
  /** Which runtime drives managed service containers. `none` (default) disables
   *  container management entirely — services then only work via self-registration,
   *  exactly as before this feature existed. */
  provider: ContainerRuntimeProvider;
  /** Docker daemon socket path (provider `docker`). */
  socketPath?: string;
  /** User-defined docker network the api shares with the service containers, so
   *  the api reaches them by container name and they self-register a reachable host. */
  network?: string;
  /** Dev mode for a host-run (non-containerized) api: a host process cannot reach a container by
   *  its docker-network alias, so managed containers publish their port to the host and self-register
   *  `localhost`. Leave false/undefined in production, where the api shares the docker network and
   *  reaches containers by name. */
  hostReachable?: boolean;
  /** Host root under which each managed service's persistent config folder lives, bind-mounted into
   *  the container so credentials survive container recreation and stay editable / backup-able as
   *  plain files (like the blob store). Default `data/services` (relative to the api cwd). */
  serviceDataPath?: string;
  /** Path inside the container where the service keeps its config folder — the developer's
   *  convention, bind-mounted from the host. Default `/app/configuration`. */
  configMountPath?: string;
}

export interface IBlobConfiguration {
  /** Root directory of the content-addressed blob store. */
  path: string;
  /** Directory for asset preview thumbnails (per-asset, replaceable —
   *  deliberately OUTSIDE the immutable blob store). */
  thumbnailsPath?: string;
}

export function getDatabaseConfig(): IDataConfiguration {
  return nconf.get("database");
}

export function getServerConfigs(): IServerConfigurations {
  return nconf.get("server");
}

export function getSearchConfig(): ISearchConfiguration {
  return nconf.get("search") ?? {};
}

export function getConfigurationManagement(): IConfigurationManagement {
  return nconf.get("configurationManagement");
}

export function getContainerRuntimeConfig(): IContainerRuntimeConfiguration {
  const config = nconf.get("containerRuntime") ?? {};
  return { provider: "none", socketPath: "/var/run/docker.sock", serviceDataPath: "data/services", configMountPath: "/app/configuration", ...config };
}

export function getBlobConfig(): IBlobConfiguration {
  const config = nconf.get("blobs") ?? { path: "data/blobs" };
  return { thumbnailsPath: "data/thumbnails", ...config };
}

export function getAppConfigs(): IAppConfigurations {
    return nconf.get("app");
}

export function getConfigurationValues(): {[key: string]: unknown} {
    return nconf.get("configurationValues");
}

