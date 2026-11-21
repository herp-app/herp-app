import { generateKeyPairSync, randomBytes } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import * as Https from 'node:https';
import * as Tls from 'node:tls';
import type { SystemLogVariant } from 'herp-types';
import { CLOUD_PROTOCOL_VERSION, CLOUD_TUNNEL_LIMITS, isCloudInstanceId } from 'herp-types/cloud';
import type { CloudInstanceId, CloudPublicJwk, CloudTransferOpenAnswer, ICloudFingerprint, ICloudResponse, ICloudTransferOpen } from 'herp-types/cloud';
import type WebSocket from 'ws';
import { instanceTokenProblems } from '../../../../test/cloudContract.js';
import { ManualScheduler } from '../../../../test/manualScheduler.js';
import { StubRelay } from '../../../../test/stubRelay.js';
import type { StubRelayDelivery } from '../../../../test/stubRelay.js';
import { CloudClock } from '../cloudClock.js';
import { CloudIdentityError } from '../CloudIdentityService.js';
import { cloudJwkThumbprint, cloudPublicJwkOf } from '../cloudKeys.js';
import CloudTunnelService, { CLOUD_TUNNEL_MAX_UNANSWERED, CLOUD_TUNNEL_SERVICE_TIMING, relaySocketOptions } from './CloudTunnelService.js';
import type { ICloudTunnelServiceOptions } from './CloudTunnelService.js';
import { cloudTunnelSocketParser } from './socketParser.js';

/**
 * @file Spec of the tunnel against a stub relay: the handshake (with the transfer capability when a
 * transfer handler is there), liveness, the relay's notices, limits, transfers handed over with a
 * dial, and stopping.
 */

const { heartbeatIntervalMs: HEARTBEAT_MS, heartbeatTimeoutMs: HEARTBEAT_TIMEOUT_MS, closeTimeoutMs: CLOSE_TIMEOUT_MS } = CLOUD_TUNNEL_SERVICE_TIMING;
const HOUR = 60 * 60 * 1000;

function idOf(raw: unknown): string {
    return typeof raw === 'object' && raw !== null && 'id' in raw && typeof raw.id === 'string' ? raw.id : '';
}

/** The answer a delivery brought, or a failure naming why there was none. */
function responseOf(delivery: StubRelayDelivery): ICloudResponse {
    if ('response' in delivery) {
        return delivery.response;
    }
    throw new Error(`The request was not answered: ${delivery.reason}.`);
}

/** The envelope handler as the tunnel sees it: answers at once, or holds the answers until the spec lets them go. */
class FakeEnvelopes {
    inFlight = 0;
    hold = false;
    readonly received: Array<unknown> = [];
    private _held: Array<() => void> = [];

    async handle(raw: unknown, ack: (response: ICloudResponse) => void): Promise<void> {
        this.received.push(raw);
        this.inFlight++;
        const answer = (): void => {
            this.inFlight--;
            ack({ id: idOf(raw), status: 200, headers: { 'content-type': 'text/plain' }, body: Buffer.from('pong') });
        };
        if (this.hold) {
            this._held.push(answer);
            return;
        }
        answer();
    }

    release(): number {
        const held = this._held.splice(0);
        held.forEach((answer) => answer());
        return held.length;
    }
}

/** What keeps the process alive right now: sockets and timers, counted by kind. */
function liveResources(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const kind of process.getActiveResourcesInfo().filter((name) => name === 'TCPSocketWrap' || name === 'Timeout')) {
        counts[kind] = (counts[kind] ?? 0) + 1;
    }
    return counts;
}

/**
 * The tunnel against a stub relay: it takes every handshake unless a case scripts a refusal, sends
 * the notices, requests and pushes a case asks for, and records what the core sent, which is held
 * against the public contract. Every timer of the tunnel (heartbeat, backoff, close) runs on a
 * scheduler the specs advance by hand; the sockets, the relay and its clock are real, the relay's
 * clock being the specs' manual one.
 */
describe('CloudTunnelService', () => {
    let scheduler: ManualScheduler;
    let relay: StubRelay;
    let clock: CloudClock;
    let envelopes: FakeEnvelopes;
    let logs: Array<{ message: string; variant: SystemLogVariant }>;
    let heard: { connected: number; entitlementChanged: number; instanceUnknown: number };
    let instanceId: CloudInstanceId;
    let privateKey: KeyObject;
    let publicJwk: CloudPublicJwk;
    let kid: string;
    let fingerprint: ICloudFingerprint;
    let tunnel: CloudTunnelService;

    const create = (options: Partial<ICloudTunnelServiceOptions> = {}): CloudTunnelService => new CloudTunnelService({
        anchor: { relayUrl: relay.url },
        clock,
        identity: { signer: async () => ({ instanceId, kid, privateKey }), fingerprint: async () => fingerprint },
        version: () => '0.8.6',
        envelopes,
        scheduler,
        now: scheduler.now,
        random: () => 0.5,
        debugSetting: () => undefined,
        log: (message, variant) => logs.push({ message, variant }),
        listener: {
            connected: () => heard.connected++,
            entitlementChanged: () => heard.entitlementChanged++,
            instanceUnknown: () => heard.instanceUnknown++,
        },
        ...options,
    });

    const online = (what: string = 'the tunnel to come online'): Promise<void> => relay.waitFor(() => tunnel.state === 'online', what);
    const inState = (state: string): Promise<void> => relay.waitFor(() => tunnel.state === state, `the tunnel to be ${state}`);
    /** The wait until the next handshake, while in backoff. */
    const delayOf = (): number => Date.parse(tunnel.status().reconnectAt ?? '') - scheduler.now();
    const request = (timeoutMs?: number): Promise<StubRelayDelivery> => relay.request(instanceId, { method: 'GET', path: '/api/users/info', headers: { authorization: 'Bearer abc' } }, timeoutMs);

    beforeEach(async () => {
        scheduler = new ManualScheduler(Date.now());
        relay = await StubRelay.start({ now: scheduler.now });
        clock = new CloudClock(scheduler.now);
        envelopes = new FakeEnvelopes();
        logs = [];
        heard = { connected: 0, entitlementChanged: 0, instanceUnknown: 0 };

        privateKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
        publicJwk = cloudPublicJwkOf(privateKey);
        kid = cloudJwkThumbprint(publicJwk);
        const id = `Instance.${randomBytes(12).toString('hex')}`;
        instanceId = isCloudInstanceId(id) ? id : undefined;
        fingerprint = { db: randomBytes(32).toString('hex'), host: randomBytes(32).toString('hex') };
        tunnel = create();
    });

    afterEach(async () => {
        relay.restore();
        envelopes.release();
        const stopped = tunnel.stop();
        // A socket whose close went into a blackhole is cut after the close timeout.
        scheduler.advance(CLOSE_TIMEOUT_MS);
        await stopped;
        const contractProblems = [...relay.contractProblems];
        await relay.close();
        // Whatever a case did, the core sent the relay nothing outside the contract.
        expect(contractProblems).toEqual([]);
    });

    describe('connecting', () => {
        it("dials with { token, protocol } and answers the relay's requests through the envelope handler", async () => {
            tunnel.start();
            await online();

            const [handshake] = relay.handshakes;
            expect(handshake.refusal).toBeUndefined();
            expect(handshake.protocol).toBe(CLOUD_PROTOCOL_VERSION);
            // No per-message deflate is offered: a frame never inflates past its cap.
            expect(handshake.headers['sec-websocket-extensions']).toBeUndefined();
            expect(handshake.claims).toMatchObject({ sub: instanceId, aud: 'relay', ver: '0.8.6', fpr: fingerprint });
            expect(instanceTokenProblems(handshake.token, { audience: 'relay', publicJwk })).toEqual([]);
            expect(heard.connected).toBe(1);

            const response = responseOf(await request());
            expect(response).toMatchObject({ status: 200, headers: { 'content-type': 'text/plain' } });
            expect(Buffer.from(response.body ?? new Uint8Array()).toString('utf8')).toBe('pong');
            expect(envelopes.received).toEqual([expect.objectContaining({ method: 'GET', path: '/api/users/info', headers: { authorization: 'Bearer abc' } })]);
            expect(tunnel.status()).toMatchObject({ state: 'online', inFlight: 0 });
            expect(tunnel.status().reason).toBeUndefined();
            expect(logs).toEqual([{ message: `Cloud Connect is connected to herp Cloud's relay (${relay.url}).`, variant: 'success' }]);

            expect(relay.entitlementChanged(instanceId)).toBe(true);
            await relay.waitFor(() => heard.entitlementChanged === 1, 'the entitlement push');
        });

        it('announces the transfer channel and hands a transfer over with a dial to the relay, signed by the instance', async () => {
            const transfers: Array<{ raw: unknown; socket?: WebSocket }> = [];
            tunnel = create({
                envelopes: Object.assign(envelopes, {
                    async handleTransfer(raw: unknown, ack: (answer: CloudTransferOpenAnswer) => void, dial: (id: string) => Promise<WebSocket>): Promise<void> {
                        const seen: { raw: unknown; socket?: WebSocket } = { raw };
                        transfers.push(seen);
                        ack({ id: idOf(raw), accepted: true });
                        seen.socket = await dial(idOf(raw));
                    },
                }),
            });
            tunnel.start();
            await online();
            expect(relay.accepted()[0].auth).toMatchObject({ capabilities: ['transfer'] });

            const open: ICloudTransferOpen = { id: 'q1-_Zz09q1-_Zz09q1-_Zz', method: 'GET', path: '/api/assets/a1/blob', headers: { authorization: 'Bearer abc' }, maxBytes: 1024, maxSeconds: 60 };
            expect(await relay.transfer(instanceId, open)).toEqual({ id: open.id, accepted: true });
            await relay.waitFor(() => relay.transferDials.length === 1 && transfers[0]?.socket !== undefined, 'the transfer socket');
            expect(transfers[0].raw).toEqual(open);
            const [dialled] = relay.transferDials;
            expect(dialled.id).toBe(open.id);
            const token = dialled.authorization?.replace(/^Bearer /, '') ?? '';
            expect(instanceTokenProblems(token, { audience: 'relay', publicJwk })).toEqual([]);
            transfers[0].socket?.terminate();
        });

        it('announces no capability without a transfer handler, and leaves a transfer unanswered', async () => {
            tunnel.start();
            await online();
            expect(relay.accepted()[0].auth).not.toHaveProperty('capabilities');
            const open: ICloudTransferOpen = { id: 'q1-_Zz09q1-_Zz09q1-_Zz', method: 'GET', path: '/api/assets/a1/blob', headers: {}, maxBytes: 1024, maxSeconds: 60 };
            expect(await relay.transfer(instanceId, open, 200)).toBeUndefined();
        });

        it("asks for websocket only, without deflate, with capped frames and attachments, and checks the relay's certificate against Node's bundled CAs", () => {
            const auth = (): void => undefined;
            const plain = relaySocketOptions('ws://127.0.0.1:9', auth, { connectTimeoutMs: 10_000 });
            expect(plain).toMatchObject({ path: '/socket.io', transports: ['websocket'], reconnection: false, forceNew: true, timeout: 10_000, perMessageDeflate: false, maxPayload: CLOUD_TUNNEL_LIMITS.maxFrameBytes, auth });
            expect(plain.parser).toBe(cloudTunnelSocketParser);
            expect(plain.agent).toBeUndefined();

            const agent = new Https.Agent();
            expect(relaySocketOptions('wss://relay.cloud.herp.app', auth, { connectTimeoutMs: 10_000, agent })).toMatchObject({ agent, ca: [...Tls.rootCertificates], rejectUnauthorized: true });
            const own = relaySocketOptions('wss://relay.cloud.herp.app', auth, { connectTimeoutMs: 10_000 });
            expect(own.agent?.options).toMatchObject({ ca: [...Tls.rootCertificates], rejectUnauthorized: true });
            own.agent?.destroy();
            agent.destroy();
        });

        it("mints every handshake anew, and never lowers its iat when the relay's clock goes back", async () => {
            // The relay's clock is known to be 20 s ahead: the first handshake is minted on it.
            clock.applyServerTime(new Date(scheduler.now() + 20_000).toISOString(), 'relay');
            tunnel.start();
            await online();

            // The relay's clock goes back; its next notice says so.
            relay.closing(instanceId, relay.notice('rate-limited', 'The tunnel exceeded its inbound byte budget.', 'backoff', 1));
            await inState('backoff');
            expect(clock.offsets().relay).toBe(0);
            expect(tunnel.status()).toMatchObject({ reason: 'rate-limited', message: 'The tunnel exceeded its inbound byte budget.' });

            scheduler.advance(delayOf());
            await online();
            const [first, second] = relay.accepted().map((handshake) => handshake.claims);
            expect(second.jti).not.toBe(first.jti);
            expect(second.iat).toBe(first.iat);
            expect(second.iat).toBeGreaterThan(Math.floor(relay.now() / 1000));
        });

        it('corrects its minting clock after token-expired, and gets in with the next handshake', async () => {
            relay.clockOffsetMs = 8 * 60_000;
            relay.refuseNext(relay.notice('token-expired', 'The token is outside its time window; check the clock.', 'backoff', 5));
            tunnel.start();
            await inState('backoff');

            expect(relay.handshakes[0].refusal).toMatchObject({ code: 'token-expired', reconnect: 'backoff', retryAfterSeconds: 5 });
            // The refused handshake was minted on the local clock, before the relay's was known.
            expect(relay.handshakes[0].claims.iat).toBe(Math.floor(scheduler.now() / 1000));
            expect(clock.offsets().relay).toBe(8 * 60_000);
            expect(tunnel.status()).toMatchObject({ state: 'backoff', reason: 'token-expired' });
            expect(delayOf()).toBe(5_500);

            scheduler.advance(5_500);
            await online();
            expect(relay.accepted()[0].claims.iat).toBe(Math.floor(relay.now() / 1000));
        });

        it('refuses to dial while DEBUG would log its packets', async () => {
            tunnel = create({ debugSetting: () => 'express:*,socket.io-client:*' });
            tunnel.start();

            expect(tunnel.status()).toMatchObject({ state: 'stopped', reason: 'debug-logging', message: expect.stringMatching(/^DEBUG switches on socket\.io-client:manager/) });
            expect(logs).toEqual([{ message: expect.stringMatching(/^Cloud Connect does not dial herp Cloud: DEBUG/), variant: 'error' }]);
            await new Promise((resolve) => setTimeout(resolve, 50));
            expect(relay.handshakes).toHaveLength(0);
        });

        it('stops while the instance key cannot be used, and retries what is only passing', async () => {
            tunnel = create({ identity: { signer: async () => { throw new CloudIdentityError('key-missing', 'The key file keys/cloud/instance.pem cannot be read.'); }, fingerprint: async () => fingerprint } });
            tunnel.start();
            await inState('stopped');
            expect(tunnel.status()).toMatchObject({ reason: 'identity', message: 'The key file keys/cloud/instance.pem cannot be read.' });

            let failures = 1;
            tunnel = create({ identity: { signer: async () => ({ instanceId, kid, privateKey }), fingerprint: async () => { if (failures-- > 0) { throw new Error('EBUSY'); } return fingerprint; } } });
            tunnel.start();
            await inState('backoff');
            expect(tunnel.status()).toMatchObject({ reason: 'transport', message: 'The handshake could not be prepared: EBUSY' });
            scheduler.advance(delayOf());
            await online();
        });
    });

    describe('liveness', () => {
        it("heartbeats report the load and take over the relay's clock, up to the protocol's limit", async () => {
            relay.clockOffsetMs = 90_000;
            tunnel.start();
            await online();
            envelopes.inFlight = 3;

            scheduler.advance(HEARTBEAT_MS);
            await relay.waitFor(() => relay.heartbeats.length === 1, 'a heartbeat');
            expect(relay.heartbeats[0].heartbeat).toEqual({ sentAt: new Date(scheduler.now()).toISOString(), inFlight: 3 });
            await relay.waitFor(() => clock.offsets().relay === 90_000, "the relay's clock");

            relay.clockOffsetMs = 24 * HOUR;
            scheduler.advance(HEARTBEAT_MS);
            await relay.waitFor(() => clock.problems().length === 1, 'the refused clock');
            expect(clock.offsets().relay).toBe(90_000);
            expect(tunnel.state).toBe('online');
        });

        it('takes an unanswered heartbeat for a silent loss, and dials again', async () => {
            tunnel.start();
            await online();

            relay.blackhole();
            scheduler.advance(HEARTBEAT_MS);
            scheduler.advance(HEARTBEAT_TIMEOUT_MS);
            expect(tunnel.status()).toMatchObject({ state: 'backoff', reason: 'heartbeat-timeout', message: 'The relay did not answer a heartbeat within 10 seconds.' });
            expect(relay.heartbeats).toHaveLength(0);

            relay.restore();
            scheduler.advance(delayOf());
            await online();
            expect(relay.accepted()).toHaveLength(2);
        });

        it('takes a heartbeat the relay leaves unanswered for a loss, too', async () => {
            tunnel.start();
            await online();

            relay.dropHeartbeats = true;
            scheduler.advance(HEARTBEAT_MS);
            await relay.waitFor(() => relay.heartbeats.length === 1, 'the heartbeat');
            scheduler.advance(HEARTBEAT_TIMEOUT_MS);
            expect(tunnel.status()).toMatchObject({ state: 'backoff', reason: 'heartbeat-timeout' });
        });

        it('dials again after the network broke, after a short jittered wait', async () => {
            tunnel.start();
            await online();

            relay.cut();
            await inState('backoff');
            expect(tunnel.status()).toMatchObject({ reason: 'transport', message: expect.stringMatching(/^The connection to the relay was lost/) });
            expect(delayOf()).toBe(750);

            scheduler.advance(750);
            await online();
            expect(heard.connected).toBe(2);
        });
    });

    describe("the relay's notices", () => {
        it('waits as long as replaced asks before it dials again', async () => {
            tunnel.start();
            await online();

            relay.closing(instanceId, relay.notice('replaced', 'A newer connection of this instance took over.', 'backoff', 60));
            await inState('backoff');
            expect(tunnel.status()).toMatchObject({ reason: 'replaced', message: 'A newer connection of this instance took over.' });
            expect(delayOf()).toBe(60_500);

            scheduler.advance(60_000);
            expect(relay.handshakes).toHaveLength(1);
            scheduler.advance(500);
            await online();
            expect(tunnel.problems()).toEqual([]);
        });

        it('points to a copy of the installation when it is replaced again and again', async () => {
            tunnel.start();
            await online();
            for (let round = 1; round <= 3; round++) {
                relay.closing(instanceId, relay.notice('replaced', 'A newer connection of this instance took over.', 'backoff', 60));
                await inState('backoff');
                scheduler.advance(delayOf());
                await online();
            }

            expect(tunnel.problems()).toEqual([expect.stringMatching(/^herp Cloud's relay handed this instance's connection to another one 3 times within ten minutes/)]);
            expect(logs.filter((log) => log.variant === 'warning')).toHaveLength(1);
            scheduler.advance(10 * 60_000);
            expect(tunnel.problems()).toEqual([]);
        });

        it('stops for good on never, until it is started again', async () => {
            tunnel.start();
            await online();

            relay.closing(instanceId, relay.notice('instance-revoked', 'The instance is revoked.', 'never'));
            await inState('stopped');
            expect(tunnel.status()).toMatchObject({ reason: 'instance-revoked', message: 'The instance is revoked.' });
            expect(logs.at(-1)).toEqual({ message: "herp Cloud's relay closed the connection for good (instance-revoked): The instance is revoked.", variant: 'warning' });
            scheduler.advance(HOUR);
            expect(relay.handshakes).toHaveLength(1);
            expect(heard.instanceUnknown).toBe(0);

            tunnel.start();
            await online();
        });

        it('stops on a refused handshake with never, and tells when the cloud no longer knows the instance', async () => {
            relay.refuseNext(relay.notice('instance-unknown', 'No such instance.', 'never'));
            tunnel.start();
            await inState('stopped');

            expect(relay.handshakes[0].refusal).toMatchObject({ code: 'instance-unknown', reconnect: 'never' });
            expect(tunnel.status()).toMatchObject({ reason: 'instance-unknown' });
            expect(heard.instanceUnknown).toBe(1);
            expect(scheduler.pendingDelays().length).toBeLessThanOrEqual(1);
        });

        it("does not count a restarting relay's refusals toward its limit, and follows the relay's wait", async () => {
            relay.refuseAll(relay.notice('relay-shutdown', 'The relay is restarting; connect to another.', 'backoff', 1));
            tunnel.start();
            for (let attempt = 1; attempt <= 12; attempt++) {
                await relay.waitFor(() => relay.handshakes.length === attempt && tunnel.state === 'backoff', `refusal ${attempt}`);
                expect(tunnel.status().reason).toBe('relay-shutdown');
                expect(delayOf()).toBe(1_500);
                scheduler.advance(1_500);
            }
            relay.refuseAll(undefined);
            await online();
            expect(relay.handshakes).toHaveLength(13);
        });

        it('opens a successor while the restarting relay still gets its answers (make before break)', async () => {
            tunnel.start();
            await online();
            envelopes.hold = true;
            const inFlight = request();
            await relay.waitFor(() => envelopes.received.length === 1, 'the request to arrive');

            // The relay restarts: it tells the live socket and leaves it open for the answers it owes.
            expect(relay.closing(instanceId, relay.notice('relay-shutdown', 'The relay is restarting; connect again.', 'backoff', 1), { close: false })).toBe(true);
            await relay.waitFor(() => tunnel.status().reason === 'relay-shutdown', 'the restart notice');
            expect(tunnel.state).toBe('online');
            expect(scheduler.pendingDelays()).toEqual([1_500]);

            scheduler.advance(1_500);
            await relay.waitFor(() => relay.accepted().length === 2 && tunnel.status().reason === undefined, 'the successor');
            expect(tunnel.state).toBe('online');
            expect(relay.openSockets(instanceId)).toBe(2);

            envelopes.hold = false;
            envelopes.release();
            expect(responseOf(await inFlight).status).toBe(200);
            await relay.waitFor(() => relay.openSockets(instanceId) === 1, 'the old socket to close');
            expect(relay.disconnects).toEqual([expect.objectContaining({ reason: 'client namespace disconnect' })]);
            expect(responseOf(await request()).status).toBe(200);
        });

        it('lets a notice on the socket it already replaced close only that socket, even one that says never', async () => {
            tunnel.start();
            await online();
            envelopes.hold = true;
            const inFlight = request();
            await relay.waitFor(() => envelopes.received.length === 1, 'the request to arrive');
            relay.closing(instanceId, relay.notice('relay-shutdown', 'The relay is restarting; connect again.', 'backoff', 1), { close: false });
            await relay.waitFor(() => tunnel.status().reason === 'relay-shutdown', 'the restart notice');
            scheduler.advance(1_500);
            await relay.waitFor(() => relay.accepted().length === 2 && tunnel.status().reason === undefined, 'the successor');

            // A notice concerns the socket it arrives on: on the old one, its reconnect concerns nobody.
            // The stub leaves the socket open, so whatever closes now is the core's doing.
            expect(relay.closing(instanceId, relay.notice('token-invalid', 'The token is not valid for this instance.', 'never'), { oldest: true, close: false })).toBe(true);
            await relay.waitFor(() => relay.openSockets(instanceId) < 2, 'the core to close a socket');
            expect(relay.openSockets(instanceId)).toBe(1);
            expect(relay.disconnects).toEqual([expect.objectContaining({ reason: 'client namespace disconnect' })]);
            expect(tunnel.status()).toMatchObject({ state: 'online' });
            expect(tunnel.status().reason).toBeUndefined();
            expect(logs.filter((log) => log.variant === 'warning')).toEqual([]);
            expect(await inFlight).toEqual({ ok: false, reason: 'disconnected' });
            envelopes.hold = false;
            envelopes.release();
            expect(responseOf(await request()).status).toBe(200);
        });

        it('cuts off a relay that sends far more requests at once than the protocol allows', async () => {
            tunnel.start();
            await online();
            envelopes.hold = true;

            const deliveries = Array.from({ length: CLOUD_TUNNEL_MAX_UNANSWERED + 1 }, () => request(2_000));
            await inState('backoff');
            expect(tunnel.status()).toMatchObject({ reason: 'transport', message: `The relay sent more than ${CLOUD_TUNNEL_MAX_UNANSWERED} requests at once, where the protocol allows 32.` });
            expect(envelopes.received).toHaveLength(CLOUD_TUNNEL_MAX_UNANSWERED);
            expect(logs.at(-1)).toMatchObject({ variant: 'warning' });
            expect((await Promise.all(deliveries)).every((delivery) => !('response' in delivery))).toBe(true);
            // The held answers go nowhere; nothing breaks.
            expect(envelopes.release()).toBe(CLOUD_TUNNEL_MAX_UNANSWERED);
        });
    });

    describe('a relay that misbehaves', () => {
        it('cuts off a relay that sends far more requests within a second than a core serves, even when each is answered at once', async () => {
            tunnel = create({ requestRate: { windowMs: 1_000, maxRequests: 100 } });
            tunnel.start();
            await online();
            const burst = (count: number): Promise<Array<StubRelayDelivery>> => Promise.all(Array.from({ length: count }, () => request(2_000)));

            expect((await burst(100)).every((delivery) => delivery.ok)).toBe(true);
            scheduler.advance(2_000);
            expect((await burst(100)).every((delivery) => delivery.ok)).toBe(true);
            expect(tunnel.state).toBe('online');

            scheduler.advance(2_000);
            await burst(101);
            await inState('backoff');
            expect(tunnel.status()).toMatchObject({ reason: 'transport', message: 'The relay sent more than 100 requests within 1 second, far more than this core serves.' });
            expect(envelopes.received).toHaveLength(300);
            expect(logs.at(-1)).toEqual({ message: `Cloud Connect closed its connection to herp Cloud's relay and reconnects: ${tunnel.status().message}`, variant: 'warning' });

            scheduler.advance(delayOf());
            await online();
        });

        it('closes on a binary packet that announces more than one attachment, before it holds a frame, and dials again', async () => {
            tunnel.start();
            await online();

            // socket.io's BINARY_EVENT announcing a million attachments in /relay, then frames for them.
            const frames = [Buffer.alloc(1024 * 1024, 1), Buffer.alloc(1024 * 1024, 2)];
            expect(relay.writeRaw(instanceId, ['51000000-/relay,["request",{"_placeholder":true,"num":0}]', ...frames])).toBe(true);
            await inState('backoff');
            expect(tunnel.status()).toMatchObject({ reason: 'transport', message: 'The connection to the relay was lost (parse error).' });
            expect(envelopes.received).toHaveLength(0);

            scheduler.advance(delayOf());
            await online();
            // A body is the one attachment a request carries; it still passes.
            const body = Buffer.from('{"query":"x"}');
            const delivery = await relay.request(instanceId, { method: 'POST', path: '/api/content/search', headers: { authorization: 'Bearer abc', 'content-type': 'application/json' }, body });
            expect(responseOf(delivery).status).toBe(200);
            expect(envelopes.received).toEqual([expect.objectContaining({ method: 'POST', body })]);
        });
    });

    describe('the frame limits of the contract', () => {
        it('carries a body of the full size both ways, each as the one attachment of its packet', async () => {
            const full = Buffer.alloc(CLOUD_TUNNEL_LIMITS.maxBodyBytes, 7);
            tunnel = create({
                envelopes: {
                    inFlight: 0,
                    handle: async (raw, ack) => {
                        const body = typeof raw === 'object' && raw !== null && 'body' in raw && raw.body instanceof Uint8Array ? raw.body : new Uint8Array();
                        ack({ id: idOf(raw), status: 200, headers: { 'content-type': 'application/octet-stream' }, body });
                    },
                },
            });
            tunnel.start();
            await online();

            const echoed = responseOf(await relay.request(instanceId, { method: 'POST', path: '/api/content/search', headers: { authorization: 'Bearer abc' }, body: full }));
            expect(Buffer.from(echoed.body ?? new Uint8Array()).equals(full)).toBe(true);
            expect(tunnel.state).toBe('online');
        });
    });

    describe('stopping', () => {
        it('closes before a disconnect is sent, and goes back to what it did when the disconnect fails', async () => {
            tunnel.start();
            await online();

            await tunnel.beginDisconnect();
            expect(tunnel.state).toBe('disconnecting');
            await relay.waitFor(() => relay.disconnects.length === 1, 'the relay to see the close');
            expect(relay.disconnects[0].reason).toBe('client namespace disconnect');
            tunnel.start();
            expect(tunnel.state).toBe('disconnecting');

            tunnel.cancelDisconnect();
            await online();

            relay.closing(instanceId, relay.notice('instance-revoked', 'The instance is revoked.', 'never'));
            await inState('stopped');
            await tunnel.beginDisconnect();
            tunnel.cancelDisconnect();
            expect(tunnel.status()).toMatchObject({ state: 'stopped', reason: 'instance-revoked' });
        });

        it('stops without leaving a socket or a timer behind', async () => {
            const before = liveResources();
            tunnel.start();
            await online();
            expect(responseOf(await request()).status).toBe(200);
            scheduler.advance(HEARTBEAT_MS);
            await relay.waitFor(() => relay.heartbeats.length === 1, 'a heartbeat');

            await tunnel.stop();

            expect(tunnel.status()).toMatchObject({ state: 'idle', inFlight: 0 });
            expect(scheduler.pendingDelays()).toEqual([]);
            expect(relay.disconnects).toEqual([expect.objectContaining({ reason: 'client namespace disconnect' })]);
            await relay.waitFor(() => JSON.stringify(liveResources()) === JSON.stringify(before), 'the sockets and timers to be gone');
            await new Promise((resolve) => setTimeout(resolve, 100));
            expect(relay.handshakes).toHaveLength(1);
        });
    });
});
