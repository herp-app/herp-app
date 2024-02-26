import { useWebSocket } from "./useWebSocket";

export default function WebSocket() {
    useWebSocket(() => {}, "/");

    return null;
}

