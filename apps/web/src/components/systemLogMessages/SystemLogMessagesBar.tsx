import { Snackbar, Alert, AlertTitle, IconButton, Slide, Button, Stack } from '@mui/material';
import type { SlideProps } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useEffect, useCallback, useRef } from 'react';
import { useSystemLogMessagesState, useSystemLogMessage } from './SystemLogMessagesContext';
import type { SystemLogMessageEntry } from './SystemLogMessagesContext';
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
        case "success": return "success";
        case "log": return "info";
        default: return "info";
    }
}

function variantToTitle(variant: string): string {
    switch (variant) {
        case "error": return "Error";
        case "warning": return "Warning";
        case "info": return "Info";
        case "success": return "Success";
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
        // Stay visible until the user acks via close/action when requireAck is set.
        if (entry.requireAck) return;
        timerRef.current = setTimeout(handleClose, AUTO_DISMISS_MS);
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
        };
    }, [handleClose, entry.requireAck]);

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
            <AlertTitle>{entry.title ?? variantToTitle(entry.variant)}</AlertTitle>
            {/* Not run through t(): producers translate at addMessage time (client) or the
                interceptor does (server). A second pass would report already-translated text
                and composed server messages (validation paths, ids) as untranslated. */}
            {entry.message}
            {entry.actions && entry.actions.length > 0 && (
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                    {entry.actions.map((action, index) => (
                        <Button
                            key={index}
                            size="small"
                            color="inherit"
                            variant="outlined"
                            onClick={() => action.onClick(entry.id, handleClose)}
                        >
                            {action.label}
                        </Button>
                    ))}
                </Stack>
            )}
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
