import { useEffect, useRef } from 'react';
import axios from 'axios';
import { manager } from '../../utils/socket/useSocketConnection';
import { socketLog, describeError } from '../../utils/socket/socketDiagnostics';
import { useSetAtom } from 'jotai';
import { serverAvailabilityAtom } from './ServerAvailabilityContext';

export default function useServerAvailabilityListener() {
    const dispatch = useSetAtom(serverAvailabilityAtom);
    const dispatchRef = useRef(dispatch);
    dispatchRef.current = dispatch;

    // Axios interceptor — registered directly so there's no callback middleman
    useEffect(() => {
        const responseInterceptor = axios.interceptors.response.use(
            (response) => {
                dispatchRef.current({ type: 'SERVER_UP' });
                return response;
            },
            (error) => {
                // No response and not a cancelled request → server unreachable
                if (!error?.response && error?.code !== 'ERR_CANCELED') {
                    // TEMPORARY: names the request that flips the availability bar. Remove with socketDiagnostics.ts.
                    socketLog('SERVER_DOWN from http request', { url: error?.config?.url, method: error?.config?.method, code: error?.code });
                    dispatchRef.current({ type: 'SERVER_DOWN' });
                }
                return Promise.reject(error);
            },
        );

        return () => {
            axios.interceptors.response.eject(responseInterceptor);
        };
    }, []);

    // Socket.IO manager-level reconnection listeners
    useEffect(() => {
        const handleReconnectError = (error: Error) => {
            // TEMPORARY: distinguishes a socket-driven outage bar from an http-driven one. Remove with socketDiagnostics.ts.
            socketLog('SERVER_DOWN from socket reconnect_error', describeError(error));
            dispatchRef.current({ type: 'SERVER_DOWN' });
        };

        const handleReconnect = () => {
            socketLog('SERVER_UP from socket reconnect');
            dispatchRef.current({ type: 'SERVER_UP' });
        };

        manager.on('reconnect_error', handleReconnectError);
        manager.on('reconnect', handleReconnect);

        return () => {
            manager.off('reconnect_error', handleReconnectError);
            manager.off('reconnect', handleReconnect);
        };
    }, []);
}
