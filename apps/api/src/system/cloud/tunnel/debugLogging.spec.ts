import { CLOUD_TUNNEL_DEBUG_NAMESPACES, tunnelDebugNamespaces } from './debugLogging.js';

describe('tunnelDebugNamespaces', () => {
    it('finds nothing without DEBUG, and nothing in namespaces of other libraries', () => {
        expect(tunnelDebugNamespaces(undefined)).toEqual([]);
        expect(tunnelDebugNamespaces('')).toEqual([]);
        expect(tunnelDebugNamespaces('express:*,socket.io:*,engine:*')).toEqual([]);
    });

    it('reads wildcards, lists and whitespace the way the debug package does', () => {
        expect(tunnelDebugNamespaces('*')).toEqual([...CLOUD_TUNNEL_DEBUG_NAMESPACES]);
        expect(tunnelDebugNamespaces('socket.io-client:*')).toEqual(['socket.io-client:manager', 'socket.io-client:socket', 'socket.io-client:url']);
        expect(tunnelDebugNamespaces('socket.io*')).toEqual(['socket.io-client', 'socket.io-client:manager', 'socket.io-client:socket', 'socket.io-client:url', 'socket.io-parser']);
        expect(tunnelDebugNamespaces('express:*  engine.io-client:websocket')).toEqual(['engine.io-client:websocket']);
        expect(tunnelDebugNamespaces('*:socket')).toEqual(['socket.io-client:socket', 'engine.io-client:socket']);
    });

    it('lets an exclusion win over any inclusion', () => {
        expect(tunnelDebugNamespaces('*,-socket.io-*,-engine.io-*')).toEqual([]);
        expect(tunnelDebugNamespaces('-socket.io-parser,socket.io-parser')).toEqual([]);
        expect(tunnelDebugNamespaces('*,-engine.io-client:*')).toEqual(['socket.io-client', 'socket.io-client:manager', 'socket.io-client:socket', 'socket.io-client:url', 'socket.io-parser']);
    });
});
