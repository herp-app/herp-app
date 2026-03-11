import { Snackbar, Alert, AlertTitle, IconButton, Slide } from '@mui/material';
import type { SlideProps } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useEffect, useCallback, useRef } from 'react';
import { useSystemLogMessagesState, useSystemLogMessage } from './SystemLogMessagesContext';
import type { SystemLogMessageEntry } from './SystemLogMessagesContext';
import T from '../translation/Translation';
import { Box } from '@mui/system';

const AUTO_DISMISS_MS = 10000;

function SlideUp(props: SlideProps) {
    return <Slide {...props} direction="up" />;
}

function variantToSeverity(variant: string): "error" | "warning" | "info" | "success" {
    switch (variant) {
        case "error": return "error";
        case "warning": return "warning";
        case "info": return "info";
        case "log": return "info";
        default: return "info";
    }
}

function variantToTitle(variant: string): string {
    switch (variant) {
        case "error": return "Error";
        case "warning": return "Warning";
        case "info": return "Info";
        case "log": return "Log";
        default: return "Message";
    }
}

function SystemLogMessageToast({ entry }: { entry: SystemLogMessageEntry }) {
    const { closeMessage } = useSystemLogMessage();
    const timerRef = useRef<ReturnType<typeof setTimeout>>();

    const handleClose = useCallback(() => {
        closeMessage(entry.id);
    }, [closeMessage, entry.id]);

    useEffect(() => {
        timerRef.current = setTimeout(handleClose, AUTO_DISMISS_MS);
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
        };
    }, [handleClose]);

    return (
        <Alert
            severity={variantToSeverity(entry.variant)}
            sx={{ mb: 1, minWidth: 300, maxWidth: 500 }}
            action={
                <IconButton size="small" color="inherit" onClick={handleClose}>
                    <CloseIcon fontSize="small" />
                </IconButton>
            }
        >
            <AlertTitle>{variantToTitle(entry.variant)}</AlertTitle>
            <T>{entry.message}</T>
        </Alert>
    );
}

export default function SystemLogMessagesBar() {
    const { messages } = useSystemLogMessagesState();
    const visibleMessages = messages.filter(m => !m.closed && m.readableOnUi);

    if (visibleMessages.length === 0) {
        return null;
    }

    return (
        <Box
            sx={{
                position: 'fixed',
                bottom: 24,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 1500,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                pointerEvents: 'none',
                '& > *': {
                    pointerEvents: 'auto',
                },
            }}
        >
            {visibleMessages.slice(-5).map(entry => (
                <Slide key={entry.id} direction="up" in={!entry.closed} mountOnEnter unmountOnExit>
                    <Box>
                        <SystemLogMessageToast entry={entry} />
                    </Box>
                </Slide>
            ))}
        </Box>
    );
}
