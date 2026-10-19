import { PacketType } from 'socket.io-parser';
import type { Packet } from 'socket.io-parser';
import { announcedAttachments, CLOUD_SOCKET_MAX_ATTACHMENTS, cloudTunnelSocketParser } from './socketParser.js';

/** The packets a decoder emits for the given wire frames. */
function decode(frames: Array<string | Buffer>): Array<Packet> {
    const decoder = new cloudTunnelSocketParser.Decoder();
    const decoded: Array<Packet> = [];
    decoder.on('decoded', (packet: Packet) => decoded.push(packet));
    frames.forEach((frame) => decoder.add(frame));
    return decoded;
}

/**
 * The tunnel's socket.io parser: the default one, except that a binary packet may announce one
 * attachment at most, since the contract lets a packet carry one body (`ICloudRequest.body`).
 */
describe('socketParser', () => {
    it('reads the attachment count of binary packets only', () => {
        expect(announcedAttachments('51-/relay,["request",{"_placeholder":true,"num":0}]')).toBe(1);
        expect(announcedAttachments('61-/relay,7[{"_placeholder":true,"num":0}]')).toBe(1);
        expect(announcedAttachments('51000000-/relay,["request",{}]')).toBe(1_000_000);
        expect(announcedAttachments('5-/relay,["request",{}]')).toBe(0);
        // Read as a number, as the default decoder reads it: blanks around the digits count.
        expect(announcedAttachments('5 2-/relay,["request",{}]')).toBe(2);
        expect(announcedAttachments('5x-/relay,["request",{}]')).toBeNaN();
        expect(announcedAttachments('2/relay,["request",{}]')).toBeUndefined();
        expect(announcedAttachments('0/relay,{"sid":"x"}')).toBeUndefined();
    });

    it('decodes what the encoder writes, a body included', () => {
        const encoder = new cloudTunnelSocketParser.Encoder();
        const body = Buffer.from('{"q":1}');
        const frames = encoder.encode({ type: PacketType.EVENT, nsp: '/relay', id: 7, data: ['request', { id: 'a', method: 'POST', path: '/api/content/search', headers: {}, body }] });
        expect(frames).toHaveLength(1 + CLOUD_SOCKET_MAX_ATTACHMENTS);

        const [packet] = decode(frames as Array<string | Buffer>);
        expect(packet).toMatchObject({ type: PacketType.EVENT, nsp: '/relay', id: 7, data: ['request', { id: 'a', body }] });
        expect(decode(['2/relay,["entitlement-changed"]'])).toEqual([{ type: PacketType.EVENT, nsp: '/relay', data: ['entitlement-changed'] }]);
    });

    it.each([
        ['51000000-/relay,["request",{"_placeholder":true,"num":0}]'],
        ['52-/relay,["request",{"_placeholder":true,"num":0},{"_placeholder":true,"num":1}]'],
        ['62-/relay,3[{"_placeholder":true,"num":0},{"_placeholder":true,"num":1}]'],
        ['5 1000-/relay,["request",{}]'],
        ['51e6-/relay,["request",{}]'],
    ])('refuses %s before it holds a single frame', (header) => {
        const decoder = new cloudTunnelSocketParser.Decoder();
        expect(() => decoder.add(header)).toThrow(/attachments/);
        // Nothing is being reconstructed, so a frame that follows is refused as well, not kept.
        expect(() => decoder.add(Buffer.alloc(16))).toThrow(/not reconstructing/);
    });
});
