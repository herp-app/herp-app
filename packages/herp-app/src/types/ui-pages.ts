// herp-app/src/types/ui-pages.ts
import type { FastifyRequest } from "fastify";
import type HerpApp from "../HerpApp.js";

export type PageFetcherArgs = {
  req: FastifyRequest;
  app: HerpApp;
  connector: HerpApp["connector"];
  params: FastifyRequest["params"];
  query: FastifyRequest["query"];
  url: string;
};

export type PageFetcher<Result = unknown> = (args: PageFetcherArgs) => Promise<Result> | Result;
