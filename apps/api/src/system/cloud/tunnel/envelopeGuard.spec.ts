import CloudEnvelopeGuard, { CLOUD_TUNNEL_REMOTE_ADDRESS } from './envelopeGuard.js';

/**
 * Telling injected requests from every other request, failing closed: only an open ticket under
 * this process's marker, from the tunnel's address, counts as a tunnelled request; a mark that is
 * anything else, or the tunnel's address without one, is refused rather than served as local.
 */
describe('CloudEnvelopeGuard', () => {
    const guard = CloudEnvelopeGuard.getInstance();

    it('reads an ordinary request as local', () => {
        expect(guard.admit(undefined, '127.0.0.1')).toEqual({ kind: 'local' });
        expect(guard.admit(undefined, undefined)).toEqual({ kind: 'local' });
    });

    it('admits an open ticket from the tunnel address, until it is closed', () => {
        const ticket = guard.open({ id: 'a', keyId: '0123456789abcdef01234567' });
        const admission = guard.admit(ticket.header, CLOUD_TUNNEL_REMOTE_ADDRESS);
        expect(admission).toEqual({ kind: 'tunnel', context: ticket.context });
        // The context is the ticket's own, so what the REST stack learns reaches the handler.
        expect(admission.kind === 'tunnel' && admission.context).toBe(ticket.context);
        ticket.close();
        expect(guard.admit(ticket.header, CLOUD_TUNNEL_REMOTE_ADDRESS)).toEqual({ kind: 'refused' });
    });

    it('refuses the tunnel address without a mark', () => {
        expect(guard.admit(undefined, CLOUD_TUNNEL_REMOTE_ADDRESS)).toEqual({ kind: 'refused' });
    });

    it('refuses a valid mark from anywhere else', () => {
        const ticket = guard.open({ id: 'b', keyId: '0123456789abcdef01234567' });
        expect(guard.admit(ticket.header, '127.0.0.1')).toEqual({ kind: 'refused' });
        ticket.close();
    });

    it.each([
        ['an empty mark', ''],
        ['no dot', 'abc'],
        ['a short marker', 'abc.0f0c6a5e-6a39-4d43-8d4a-2a8e7d3b9a10'],
        ['a marker of the right length that is not this process\'s', `${'A'.repeat(43)}.0f0c6a5e-6a39-4d43-8d4a-2a8e7d3b9a10`],
        ['a multibyte marker of the right length in characters', `${'ä'.repeat(43)}.x`],
    ])('refuses %s', (_label, header) => {
        expect(guard.admit(header, CLOUD_TUNNEL_REMOTE_ADDRESS)).toEqual({ kind: 'refused' });
    });

    it('refuses the marker with an unknown ticket, and a header sent twice', () => {
        const ticket = guard.open({ id: 'c', keyId: '0123456789abcdef01234567' });
        const marker = ticket.header.slice(0, ticket.header.indexOf('.'));
        expect(guard.admit(`${marker}.0f0c6a5e-6a39-4d43-8d4a-2a8e7d3b9a10`, CLOUD_TUNNEL_REMOTE_ADDRESS)).toEqual({ kind: 'refused' });
        expect(guard.admit([ticket.header, ticket.header], CLOUD_TUNNEL_REMOTE_ADDRESS)).toEqual({ kind: 'refused' });
        ticket.close();
        expect(guard.openCount).toBe(0);
    });
});
