// herp-service/src/types/ui-pages.ts
import type { FastifyRequest } from "fastify";
import type HerpService from "../HerpService.js";

export type PageFetcherArgs = {
  req: FastifyRequest;
  service: HerpService;
  connector: HerpService["connector"];
  params: FastifyRequest["params"];
  query: FastifyRequest["query"];
  url: string;
};

export type PageFetcher<Result = unknown> = (args: PageFetcherArgs) => Promise<Result> | Result;
