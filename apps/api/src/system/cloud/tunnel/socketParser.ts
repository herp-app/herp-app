import { Decoder, Encoder, PacketType } from 'socket.io-parser';

/**
 * @file The tunnel's socket.io parser: the default one, with at most one binary attachment per
 * packet, since the contract lets a packet carry one body at most (`ICloudRequest.body`).
 *
 * Only a body is binary, and a packet carries at most one. The default Decoder takes the number of
 * attachments a binary packet announces on trust and keeps every binary frame that follows until
 * that many have come, before any `request` event fires and outside every limit of the tunnel: a
 * relay that announces a million attachments could make the core hold frame after frame until the
 * whole installation runs out of memory. This Decoder throws on a binary packet that announces more
 * than one; socket.io-client then closes the connection (`parse error`), and the tunnel dials anew
 * with its backoff.
 *
 * socket.io-parser 4.2.5, which socket.io-client uses here, has no `maxAttachments` option yet (later
 * releases have), so the count is read from the packet's header before the default decoder sees it.
 */

/** The binary attachments one packet may announce: a request's body. */
export const CLOUD_SOCKET_MAX_ATTACHMENTS = 1;

/**
 * The attachment count a binary packet's header announces: the characters between its type and the
 * first dash (`51-/relay,[...]`). Undefined for every other packet; NaN for a count that is none,
 * which the default decoder refuses itself.
 */
export function announcedAttachments(packet: string): number | undefined {
    const type = Number(packet.charAt(0));
    if (type !== PacketType.BINARY_EVENT && type !== PacketType.BINARY_ACK) {
        return undefined;
    }
    const dash = packet.indexOf('-');
    return dash < 0 ? undefined : Number(packet.slice(1, dash));
}

class CloudTunnelDecoder extends Decoder {
    public add(packet: unknown): void {
        if (typeof packet === 'string') {
            const attachments = announcedAttachments(packet);
            // Written so that NaN, which compares false with everything, is refused as well.
            if (attachments !== undefined && !(attachments <= CLOUD_SOCKET_MAX_ATTACHMENTS)) {
                throw new Error(`A binary packet announced ${attachments} attachments; the tunnel takes at most ${CLOUD_SOCKET_MAX_ATTACHMENTS}.`);
            }
        }
        super.add(packet);
    }
}

/** The parser for socket.io-client's `parser` option: the default Encoder and the limited Decoder. */
export const cloudTunnelSocketParser = { Encoder, Decoder: CloudTunnelDecoder };
