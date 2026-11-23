import { Box, Chip, Paper } from '@mui/material';
import { IconButton, Text } from "herp-ui";
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import { useSystemLogMessagesState, useSystemLogMessage } from './SystemLogMessagesContext';
import T from '../translation/Translation';
import u from "../../ui/layout/utils.module.css";

function variantColor(variant: string): "error" | "warning" | "info" | "default" {
    switch (variant) {
        case "error": return "error";
        case "warning": return "warning";
        case "info": return "info";
        default: return "default";
    }
}

function formatTimestamp(ts: string): string {
    const d = new Date(ts);
    return d.toLocaleString();
}

export default function SystemLogMessagesPage() {
    const { messages } = useSystemLogMessagesState();
    const { clearAll } = useSystemLogMessage();

    const sortedMessages = [...messages].reverse();

    return (
        <Box sx={{ p: 3, maxWidth: 900, margin: '0 auto' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Text variant="h5"><T>Logs</T></Text>
                {messages.length > 0 && (
                    <IconButton onClick={clearAll} title="Clear all">
                        <DeleteSweepIcon />
                    </IconButton>
                )}
            </Box>

            <Paper variant="outlined" sx={{ overflow: 'auto', maxHeight: '80vh' }}>
                {sortedMessages.length === 0 && (
                    <Text className={u.p3} variant="body2" color="muted" align="center">
                        <T>No log messages</T>
                    </Text>
                )}
                {sortedMessages.map((entry) => (
                    <Box
                        key={entry.id}
                        sx={{
                            display: 'flex',
                            gap: 1.5,
                            alignItems: 'flex-start',
                            p: 1.5,
                            borderBottom: '1px solid',
                            borderColor: 'divider',
                            opacity: entry.closed ? 0.5 : 1,
                            '&:hover': {
                                backgroundColor: 'action.hover',
                            }
                        }}
                    >
                        <Chip
                            label={entry.variant}
                            size="small"
                            color={variantColor(entry.variant)}
                            sx={{ minWidth: 60 }}
                        />
                        <Chip
                            label={entry.source}
                            size="small"
                            variant="outlined"
                            sx={{ minWidth: 55 }}
                        />
                        <Box sx={{ flex: 1 }}>
                            <Text className={u.breakWord} variant="body2">
                                {entry.message}
                            </Text>
                            <Text variant="caption" color="muted">
                                {formatTimestamp(entry.timestamp)}
                                {entry.category && ` - ${entry.category}`}
                            </Text>
                        </Box>
                    </Box>
                ))}
            </Paper>
        </Box>
    );
}
