import type { ISystemLogMessage, SystemLogSource } from 'herp-types';
import { useEffect, useRef, useState, useCallback } from 'react';
import { Box, Typography, Chip, Paper } from '@mui/material';
import { ToggleGroup } from 'herp-ui';
import useSocketConnection from '../../../utils/socket/useSocketConnection';
import T, { useT } from '../../../components/translation/Translation';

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
    return d.toLocaleTimeString() + "." + String(d.getMilliseconds()).padStart(3, "0");
}

export default function LogViewer() {
    const t = useT();
    const [logs, setLogs] = useState<ISystemLogMessage[]>([]);
    const [sourceFilter, setSourceFilter] = useState<"all" | SystemLogSource>("all");
    const containerRef = useRef<HTMLDivElement>(null);
    const autoScrollRef = useRef(true);

    const [socket] = useSocketConnection("/system-log-messages", { disconnectOnUnmount: true });

    // Handle initial logs
    useEffect(() => {
        function onInitialLogs(initialLogs: ISystemLogMessage[]) {
            setLogs(initialLogs);
        }

        function onNewLog(log: ISystemLogMessage) {
            setLogs(prev => [...prev, log]);
        }

        socket.on("initialLogs" as any, onInitialLogs);
        socket.on("log" as any, onNewLog);

        return () => {
            socket.off("initialLogs" as any, onInitialLogs);
            socket.off("log" as any, onNewLog);
        };
    }, [socket]);

    // Auto-scroll to bottom when new logs arrive
    useEffect(() => {
        if (autoScrollRef.current && containerRef.current) {
            containerRef.current.scrollTop = containerRef.current.scrollHeight;
        }
    }, [logs]);

    const handleScroll = useCallback(() => {
        if (!containerRef.current) return;
        const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
        autoScrollRef.current = scrollHeight - scrollTop - clientHeight < 50;
    }, []);

    const filteredLogs = sourceFilter === "all"
        ? logs
        : logs.filter(log => log.source === sourceFilter);

    return (
        <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', p: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography variant="h5"><T>System Log Messages</T></Typography>
                <ToggleGroup<"all" | SystemLogSource>
                    size="small"
                    aria-label={t("Source")}
                    options={[
                        { value: "all", label: t("All") },
                        { value: "server", label: t("Server") },
                        { value: "client", label: t("Client") },
                    ]}
                    value={sourceFilter}
                    onValueChange={setSourceFilter}
                />
            </Box>

            <Paper
                ref={containerRef}
                onScroll={handleScroll}
                variant="outlined"
                sx={{
                    flex: 1,
                    overflow: 'auto',
                    p: 1,
                    fontFamily: 'monospace',
                    fontSize: '0.85rem',
                    backgroundColor: 'background.default',
                }}
            >
                {filteredLogs.length === 0 && (
                    <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                        <T>No log messages yet</T>
                    </Typography>
                )}
                {filteredLogs.map((log) => (
                    <Box
                        key={log.id}
                        sx={{
                            display: 'flex',
                            gap: 1,
                            alignItems: 'flex-start',
                            py: 0.3,
                            borderBottom: '1px solid',
                            borderColor: 'divider',
                            '&:hover': {
                                backgroundColor: 'action.hover',
                            }
                        }}
                    >
                        <Typography
                            variant="caption"
                            sx={{ color: 'text.secondary', whiteSpace: 'nowrap', minWidth: 100 }}
                        >
                            {formatTimestamp(log.timestamp)}
                        </Typography>
                        <Chip
                            label={log.variant}
                            size="small"
                            color={variantColor(log.variant)}
                            sx={{ minWidth: 60, height: 20, fontSize: '0.7rem' }}
                        />
                        <Chip
                            label={log.source}
                            size="small"
                            variant="outlined"
                            sx={{ minWidth: 55, height: 20, fontSize: '0.7rem' }}
                        />
                        <Typography variant="body2" sx={{ flex: 1, wordBreak: 'break-word' }}>
                            {log.message}
                        </Typography>
                    </Box>
                ))}
            </Paper>
        </Box>
    );
}
