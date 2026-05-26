import { render, screen, act } from '@testing-library/react';
import { SystemLogMessagesProvider, useSystemLogMessage } from './SystemLogMessagesContext';
import SystemLogMessagesBar from './SystemLogMessagesBar';
import type { ISystemLogMessage } from 'herp-types';

vi.mock('axios', () => ({
    default: {
        post: vi.fn(() => Promise.resolve({ data: {} })),
        get: vi.fn(),
        defaults: { headers: { common: {} } },
    },
}));

// Mock Translation component to just render children
vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (s: string) => s,
}));

function createTestMessage(overrides: Partial<ISystemLogMessage> = {}): ISystemLogMessage {
    return {
        id: "test-" + Math.random().toString(36).substring(2),
        message: "Test error message",
        category: "administration",
        variant: "error",
        readableOnUi: true,
        source: "server",
        timestamp: new Date().toISOString(),
        ...overrides,
    };
}

// Helper component that adds messages to context via button click
function MessageAdder({ messages }: { messages: ISystemLogMessage[] }) {
    const { addMessage } = useSystemLogMessage();

    return (
        <button
            data-testid="add-messages"
            onClick={() => {
                messages.forEach(m => addMessage(m));
            }}
        />
    );
}

function renderWithMessages(messages: ISystemLogMessage[]) {
    const result = render(
        <SystemLogMessagesProvider>
            <MessageAdder messages={messages} />
            <SystemLogMessagesBar />
        </SystemLogMessagesProvider>
    );

    // Trigger adding messages
    act(() => {
        result.getByTestId("add-messages").click();
    });

    return result;
}

describe("SystemLogMessagesBar", () => {

    it("should render nothing when no messages", () => {
        const { container } = render(
            <SystemLogMessagesProvider>
                <SystemLogMessagesBar />
            </SystemLogMessagesProvider>
        );

        expect(container.querySelector('[role="alert"]')).toBeNull();
    });

    it("should display an error message", () => {
        renderWithMessages([
            createTestMessage({ message: "Something went wrong" }),
        ]);

        expect(screen.getByText("Something went wrong")).toBeDefined();
    });

    it("should show the variant title", () => {
        renderWithMessages([
            createTestMessage({ variant: "warning", message: "Be careful" }),
        ]);

        expect(screen.getByText("Warning")).toBeDefined();
        expect(screen.getByText("Be careful")).toBeDefined();
    });

    it("should not display messages with readableOnUi=false", () => {
        renderWithMessages([
            createTestMessage({ message: "Hidden message", readableOnUi: false }),
        ]);

        expect(screen.queryByText("Hidden message")).toBeNull();
    });

    it("should show max 5 messages", () => {
        const messages = Array.from({ length: 8 }, (_, i) =>
            createTestMessage({ id: `msg-${i}`, message: `Error ${i}` })
        );

        renderWithMessages(messages);

        // Only last 5 should be visible
        expect(screen.queryByText("Error 0")).toBeNull();
        expect(screen.queryByText("Error 1")).toBeNull();
        expect(screen.queryByText("Error 2")).toBeNull();
        expect(screen.getByText("Error 3")).toBeDefined();
        expect(screen.getByText("Error 7")).toBeDefined();
    });

    it("should have a close button on each message", () => {
        renderWithMessages([
            createTestMessage({ message: "Closable message" }),
        ]);

        // There's a close IconButton and the add-messages button
        const buttons = screen.getAllByRole("button");
        // At least the close button + the add-messages helper button
        expect(buttons.length).toBeGreaterThanOrEqual(2);
    });
});
