import { useEffect, useState, useCallback, useRef } from 'react';
import { Alert, Button, Collapse } from '@mui/material';
import axios from 'axios';
import Config from '../../Config';
import { useAtomValue, useSetAtom } from 'jotai';
import { serverAvailabilityAtom } from './ServerAvailabilityContext';
import useServerAvailabilityListener from './useServerAvailabilityListener';

export default function ServerAvailabilityBar() {
    useServerAvailabilityListener();
    const { available, nextRetryAt } = useAtomValue(serverAvailabilityAtom);
    const dispatch = useSetAtom(serverAvailabilityAtom);
    const [countdown, setCountdown] = useState(0);
    const [checking, setChecking] = useState(false);
    const [showReconnected, setShowReconnected] = useState(false);
    const wasDown = useRef(false);

    const checkServer = useCallback(async (isAutoRetry: boolean) => {
        setChecking(true);
        try {
            await axios.get(`${Config.backend_uri}/health`);
            dispatch({ type: 'SERVER_UP' });
        } catch {
            if (isAutoRetry) {
                dispatch({ type: 'RETRY_FAILED' });
            }
        } finally {
            setChecking(false);
        }
    }, [dispatch]);

    // Track transitions from down → up for the green notification
    useEffect(() => {
        if (!available) {
            wasDown.current = true;
        } else if (wasDown.current) {
            wasDown.current = false;
            setShowReconnected(true);
        }
    }, [available]);

    // Auto-hide green notification after 5 seconds
    useEffect(() => {
        if (!showReconnected) return;
        const timeout = setTimeout(() => setShowReconnected(false), 5000);
        return () => clearTimeout(timeout);
    }, [showReconnected]);

    // Countdown timer
    useEffect(() => {
        if (available || !nextRetryAt) return;

        const tick = () => {
            const remaining = Math.max(0, Math.ceil((nextRetryAt - Date.now()) / 1000));
            setCountdown(remaining);
        };

        tick();
        const interval = setInterval(tick, 1000);
        return () => clearInterval(interval);
    }, [available, nextRetryAt]);

    // Auto-retry when countdown reaches 0
    useEffect(() => {
        if (available || countdown > 0 || !nextRetryAt || checking) return;
        checkServer(true);
    }, [available, countdown, nextRetryAt, checking, checkServer]);

    return (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1201 }}>
            <Collapse in={!available}>
                <Alert
                    severity="error"
                    sx={{ borderRadius: 0 }}
                    action={
                        <Button
                            color="inherit"
                            size="small"
                            disabled={checking}
                            onClick={() => checkServer(false)}
                        >
                            {checking ? 'Checking...' : 'Retry Now'}
                        </Button>
                    }
                >
                    Server is not available. Retrying in {countdown}s...
                </Alert>
            </Collapse>
            <Collapse in={showReconnected}>
                <Alert severity="success" sx={{ borderRadius: 0 }}>
                    Server is back online.
                </Alert>
            </Collapse>
        </div>
    );
}
