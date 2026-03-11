import { renderHook, act } from '@testing-library/react-hooks';
import { SystemLogMessagesProvider, useSystemLogMessagesState, useSystemLogMessage } from './SystemLogMessagesContext';
import type { ISystemLogMessage } from 'herp-types';

// Mock axios
vi.mock('axios', () => ({
    default: {
        post: vi.fn(() => Promise.resolve({ data: {} })),
        defaults: { headers: { common: {} } },
    },
}));

function createTestMessage(overrides: Partial<ISystemLogMessage> = {}): ISystemLogMessage {
    return {
        id: "test-" + Math.random().toString(36).substring(2),
        message: "Test message",
        category: "administration",
        variant: "error",
        readableOnUi: true,
        source: "server",
        timestamp: new Date().toISOString(),
        ...overrides,
    };
}

describe("SystemLogMessagesContext", () => {

    describe("useSystemLogMessagesState", () => {
        it("should have empty messages initially", () => {
            const { result } = renderHook(() => useSystemLogMessagesState(), {
                wrapper: SystemLogMessagesProvider,
            });

            expect(result.current.messages).toEqual([]);
        });
    });

    describe("useSystemLogMessage", () => {
        it("should add a message", () => {
            const { result: stateResult } = renderHook(() => ({
                state: useSystemLogMessagesState(),
                actions: useSystemLogMessage(),
            }), {
                wrapper: SystemLogMessagesProvider,
            });

            const msg = createTestMessage({ message: "Hello" });

            act(() => {
                stateResult.current.actions.addMessage(msg);
            });

            expect(stateResult.current.state.messages).toHaveLength(1);
            expect(stateResult.current.state.messages[0].message).toBe("Hello");
            expect(stateResult.current.state.messages[0].closed).toBe(false);
        });

        it("should close a message", () => {
            const { result } = renderHook(() => ({
                state: useSystemLogMessagesState(),
                actions: useSystemLogMessage(),
            }), {
                wrapper: SystemLogMessagesProvider,
            });

            const msg = createTestMessage({ id: "close-me" });

            act(() => {
                result.current.actions.addMessage(msg);
            });

            act(() => {
                result.current.actions.closeMessage("close-me");
            });

            expect(result.current.state.messages[0].closed).toBe(true);
        });

        it("should clear all messages", () => {
            const { result } = renderHook(() => ({
                state: useSystemLogMessagesState(),
                actions: useSystemLogMessage(),
            }), {
                wrapper: SystemLogMessagesProvider,
            });

            act(() => {
                result.current.actions.addMessage(createTestMessage());
                result.current.actions.addMessage(createTestMessage());
            });

            act(() => {
                result.current.actions.clearAll();
            });

            expect(result.current.state.messages).toHaveLength(0);
        });

        it("should prevent duplicate consecutive messages", () => {
            const { result } = renderHook(() => ({
                state: useSystemLogMessagesState(),
                actions: useSystemLogMessage(),
            }), {
                wrapper: SystemLogMessagesProvider,
            });

            const msg1 = createTestMessage({ id: "1", message: "Duplicate" });
            const msg2 = createTestMessage({ id: "2", message: "Duplicate" });

            act(() => {
                result.current.actions.addMessage(msg1);
            });

            act(() => {
                result.current.actions.addMessage(msg2);
            });

            expect(result.current.state.messages).toHaveLength(1);
        });

        it("should allow same message after it has been closed", () => {
            const { result } = renderHook(() => ({
                state: useSystemLogMessagesState(),
                actions: useSystemLogMessage(),
            }), {
                wrapper: SystemLogMessagesProvider,
            });

            const msg1 = createTestMessage({ id: "1", message: "Repeated" });
            const msg2 = createTestMessage({ id: "2", message: "Repeated" });

            act(() => {
                result.current.actions.addMessage(msg1);
            });

            act(() => {
                result.current.actions.closeMessage("1");
            });

            act(() => {
                result.current.actions.addMessage(msg2);
            });

            expect(result.current.state.messages).toHaveLength(2);
        });

        it("should keep max 50 messages", () => {
            const { result } = renderHook(() => ({
                state: useSystemLogMessagesState(),
                actions: useSystemLogMessage(),
            }), {
                wrapper: SystemLogMessagesProvider,
            });

            act(() => {
                for (let i = 0; i < 55; i++) {
                    result.current.actions.addMessage(
                        createTestMessage({ id: `msg-${i}`, message: `Message ${i}` })
                    );
                }
            });

            expect(result.current.state.messages).toHaveLength(50);
            // First 5 should have been evicted
            expect(result.current.state.messages[0].id).toBe("msg-5");
        });

        it("should send message to server when sendToServer is true", async () => {
            const axios = (await import('axios')).default;

            const { result } = renderHook(() => useSystemLogMessage(), {
                wrapper: SystemLogMessagesProvider,
            });

            const msg = createTestMessage({ message: "Send to server" });

            act(() => {
                result.current.addMessage(msg, true);
            });

            expect(axios.post).toHaveBeenCalledWith(
                expect.stringContaining("/system-log-messages"),
                expect.objectContaining({
                    message: "Send to server",
                    source: "client",
                })
            );
        });

        it("should not send message to server when sendToServer is false", async () => {
            const axios = (await import('axios')).default;
            vi.mocked(axios.post).mockClear();

            const { result } = renderHook(() => useSystemLogMessage(), {
                wrapper: SystemLogMessagesProvider,
            });

            const msg = createTestMessage({ message: "Local only" });

            act(() => {
                result.current.addMessage(msg, false);
            });

            expect(axios.post).not.toHaveBeenCalled();
        });
    });
});
