import { useEffect, useState, useCallback, useRef } from 'react';
import { Alert, Button, Collapse } from 'herp-ui';
import axios from 'axios';
import Config from '../../Config';
import { useAtomValue, useSetAtom } from 'jotai';
import { serverAvailabilityAtom } from './ServerAvailabilityContext';
import useServerAvailabilityListener from './useServerAvailabilityListener';
import { useT } from '../translation/Translation';
import styles from './ServerAvailabilityBar.module.css';

/**
 * @file The notice that the server cannot be reached: a herp-ui error Alert floating at the top of the
 * window with the countdown to the next try and a "Retry now" button; when the server is back, a
 * success Alert for five seconds. Both slide in and out (Collapse).
 */

export default function ServerAvailabilityBar() {
    const t = useT();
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
        <div className={styles.root}>
            <Collapse in={!available}>
                <div className={styles.banner}>
                    <Alert
                        severity="error"
                        action={
                            <Button
                                color="inherit"
                                size="small"
                                loading={checking}
                                onClick={() => checkServer(false)}
                            >
                                {t('Retry now')}
                            </Button>
                        }
                    >
                        {t('The server is not available. Next try in $seconds s.', { '$seconds': countdown })}
                    </Alert>
                </div>
            </Collapse>
            <Collapse in={showReconnected}>
                <div className={styles.banner}>
                    <Alert severity="success">{t('The server is back online.')}</Alert>
                </div>
            </Collapse>
        </div>
    );
}
