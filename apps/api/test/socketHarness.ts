import type User from "../src/system/user/User.js";

/**
 * @file Mock socket.io socket and server for namespace specs: handshake credentials, listeners,
 * the middleware chain and what the server emits, plus socket.io's dispatch of an inbound event.
 */

type Handler = (...args: unknown[]) => unknown;
type Middleware = (event: unknown[], next: () => void) => unknown;

/**
 * The part of a socket.io socket that NamespaceSocket and the namespaces touch: the handshake
 * credentials, the listeners, the middleware chain, the auth timers and what the server emits.
 */
export class MockSocket {
    public User: User | undefined;
    public token: string | undefined;
    public signature: string | undefined;
    public checkValidity: NodeJS.Timeout | undefined;
    public checkDisconnect: NodeJS.Timeout | undefined;
    public apiKeyValidUntil: number | undefined;
    public disconnected = false;
    public readonly handshake: { auth: { token?: string; signature?: string } } = { auth: {} };
    public readonly nsp: { name: string };
    public readonly emitted: Array<{ event: string; payload: unknown }> = [];
    private readonly _handlers = new Map<string, Handler[]>();
    private readonly _middleware: Middleware[] = [];

    constructor(nspName: string) {
        this.nsp = { name: nspName };
    }

    public emit(event: string, payload?: unknown): void {
        this.emitted.push({ event, payload });
    }

    public on(event: string, handler: Handler): void {
        this._handlers.set(event, [...(this._handlers.get(event) ?? []), handler]);
    }

    public use(middleware: Middleware): void {
        this._middleware.push(middleware);
    }

    /** Runs an inbound event through the socket's middleware, as socket.io does. */
    public async inbound(event: unknown[]): Promise<void> {
        for (const middleware of this._middleware) {
            await new Promise<void>((resolve) => {
                void middleware(event, resolve);
            });
        }
    }

    /**
     * Delivers an inbound event as socket.io does: through the middleware registered at its
     * arrival (all of them get the same event array), then a tick later to the listeners
     * registered by then. An event without a listener is dropped. Resolves once the event was
     * dispatched; never for an event a middleware holds.
     */
    public deliver(event: [string, ...unknown[]]): Promise<void> {
        const chain = [...this._middleware];
        return new Promise<void>((resolve) => {
            const run = (index: number): void => {
                if (index >= chain.length) {
                    process.nextTick(() => {
                        const [name, ...args] = event;
                        for (const handler of this._handlers.get(name) ?? []) {
                            void handler(...args);
                        }
                        resolve();
                    });
                    return;
                }
                void chain[index](event, () => run(index + 1));
            };
            run(0);
        });
    }

    /** How many listeners the socket has for `event`. */
    public listenerCount(event: string): number {
        return this._handlers.get(event)?.length ?? 0;
    }

    public disconnect(): void {
        this.disconnected = true;
    }

    /** Calls the listeners of an event, as if the client had sent it. */
    public async trigger(event: string, ...args: unknown[]): Promise<void> {
        for (const handler of this._handlers.get(event) ?? []) {
            await handler(...args);
        }
    }

    /** The payloads the server emitted to this socket under `event`. */
    public received(event: string): unknown[] {
        return this.emitted.filter((e) => e.event === event).map((e) => e.payload);
    }

    /** Clears the auth timers NamespaceSocket arms, so a spec leaves no open handles. */
    public stopTimers(): void {
        clearTimeout(this.checkValidity);
        clearTimeout(this.checkDisconnect);
    }
}

/** Stands in for the socket.io server: hands the namespace's connection handler a mock socket. */
export class MockServer {
    private _onConnection: Handler | undefined;

    public of() {
        return {
            on: (event: string, handler: Handler) => {
                if (event === "connection") {
                    this._onConnection = handler;
                }
            },
        };
    }

    public async connect(socket: MockSocket): Promise<void> {
        await this._onConnection?.(socket);
    }
}
