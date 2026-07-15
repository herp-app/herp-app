/**
 * Minimal request/response shapes the route handlers rely on. Kept local so
 * the service does not need a direct dependency on fastify's type surface
 * (fastify is a transitive dependency of herp-service). The objects passed at
 * runtime are real fastify Request/Reply instances and satisfy these shapes.
 */
export interface HttpRequest<Body = unknown, Params = Record<string, string>, Query = Record<string, string>> {
    headers: Record<string, string | string[] | undefined>;
    body: Body;
    params: Params;
    query: Query;
}

export interface HttpReply {
    code(statusCode: number): HttpReply;
    send(payload: unknown): HttpReply;
}

export type HttpHandler = (req: HttpRequest<any, any, any>, res: HttpReply) => unknown | Promise<unknown>;

export interface RouteApp {
    get(path: string, handler: HttpHandler): void;
    post(path: string, handler: HttpHandler): void;
    patch(path: string, handler: HttpHandler): void;
    delete(path: string, handler: HttpHandler): void;
}

/** Reads a single header value regardless of array form. */
export function header(req: HttpRequest, name: string): string | undefined {
    const value = req.headers[name.toLowerCase()];
    return Array.isArray(value) ? value[0] : value;
}
