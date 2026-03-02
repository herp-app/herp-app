import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { IFormCollaborationDocument } from "./useFormCollaboration";
import type { ISyncDocumentPresent } from "herp-types";


// ─── Mocks ──────────────────────────────────────────────────────────

let mockDocument: IFormCollaborationDocument | null;
let mockPresence: ISyncDocumentPresent[];
let mockUpdateDocument: ReturnType<typeof vi.fn>;
let mockDispatchForm: ReturnType<typeof vi.fn>;
let mockFormOnChangeCallback: Function | null;
let mockEmit: ReturnType<typeof vi.fn>;


vi.mock("../useSharedDocument", () => ({
    useSharedDocument: vi.fn(),
}));

vi.mock("../../components/forms/formContext/FormContext", () => ({
    useFormDispatch: vi.fn(),
    useFormOnChange: vi.fn(),
}));

vi.mock("./useSocketConnection", () => ({
    default: vi.fn(),
}));


import useFormCollaboration from "./useFormCollaboration";
import { useSharedDocument } from "../useSharedDocument";
import { useFormDispatch, useFormOnChange } from "../../components/forms/formContext/FormContext";
import useSocketConnection from "./useSocketConnection";


// ─── Test Data ──────────────────────────────────────────────────────

const testRenderedFields = {
    title: {
        _hid: "Field.1",
        hid: "Field.1",
        initialValue: "Hello",
        value: "Hello",
        touched: false,
        changed: false,
        error: null,
        errorShow: false,
        edits: [],
        focus: [],
        path: ["title"],
        schemaPath: ["title"],
        excluded: false,
        field: {} as any,
    },
    description: {
        _hid: "Field.2",
        hid: "Field.2",
        initialValue: "World",
        value: "World",
        touched: false,
        changed: false,
        error: null,
        errorShow: false,
        edits: [],
        focus: [],
        path: ["description"],
        schemaPath: ["description"],
        excluded: false,
        field: {} as any,
    },
};

const testUser = {
    _hid: "User.1",
    realName: "Alice",
    username: "alice",
    email: "alice@example.com",
    password: "",
    language: "en",
    roles: [],
};

const testDocument: IFormCollaborationDocument = {
    _hid: "Test.1",
    renderedFields: testRenderedFields as any,
    collaborators: [{ user: testUser, lastSeen: new Date() }],
    initialContent: { _hid: "Content.1", title: "Hello", description: "World" },
};

const testPresence: ISyncDocumentPresent[] = [
    { user: testUser as any, lastSeen: new Date() },
];


// ─── Setup ──────────────────────────────────────────────────────────

beforeEach(() => {
    mockDocument = null;
    mockPresence = [];
    mockUpdateDocument = vi.fn();
    mockDispatchForm = vi.fn();
    mockFormOnChangeCallback = null;
    mockEmit = vi.fn();

    vi.mocked(useSharedDocument).mockReturnValue({
        document: mockDocument as any,
        updateDocument: mockUpdateDocument,
        presence: mockPresence,
        version: 0,
    });

    vi.mocked(useFormDispatch).mockReturnValue(mockDispatchForm);

    vi.mocked(useFormOnChange).mockImplementation((callback: any) => {
        mockFormOnChangeCallback = callback;
    });

    vi.mocked(useSocketConnection).mockReturnValue([{} as any, mockEmit]);
});


// ─── Helper ─────────────────────────────────────────────────────────

const defaultParams = {
    formId: "Form.1",
    collaborationId: "Form.1__Content__system__users.123",
};


// ─── Tests ──────────────────────────────────────────────────────────

describe("useFormCollaboration", () => {

    // ────────────────────────────────────────────────────────────────
    // 1. Return Value
    // ────────────────────────────────────────────────────────────────
    describe("Return Value", () => {

        it("should return document, presence, and setValues", () => {
            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            expect(result.current).toHaveProperty("document");
            expect(result.current).toHaveProperty("presence");
            expect(result.current).toHaveProperty("setValues");
            expect(typeof result.current.setValues).toBe("function");
        });


        it("should return null document initially", () => {
            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            expect(result.current.document).toBeNull();
        });


        it("should return empty presence initially", () => {
            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            expect(result.current.presence).toEqual([]);
        });


        it("should return document when useSharedDocument provides one", () => {
            vi.mocked(useSharedDocument).mockReturnValue({
                document: testDocument as any,
                updateDocument: mockUpdateDocument,
                presence: testPresence,
                version: 1,
            });

            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            expect(result.current.document).toEqual(testDocument);
            expect(result.current.presence).toEqual(testPresence);
        });

    });


    // ────────────────────────────────────────────────────────────────
    // 2. useSharedDocument Integration
    // ────────────────────────────────────────────────────────────────
    describe("useSharedDocument Integration", () => {

        it("should pass correct namespace to useSharedDocument", () => {
            renderHook(() => useFormCollaboration(defaultParams));

            expect(useSharedDocument).toHaveBeenCalledWith(
                expect.objectContaining({
                    namespace: `/formCollaboration/${defaultParams.collaborationId}`,
                    presence: true,
                })
            );
        });


        it("should pass initialContent as defaultDocument", () => {
            const initialContent: IFormCollaborationDocument = {
                renderedFields: testRenderedFields as any,
                collaborators: [],
                initialContent: { _hid: "test", title: "init" },
            };

            renderHook(() => useFormCollaboration({
                ...defaultParams,
                initialContent,
            }));

            expect(useSharedDocument).toHaveBeenCalledWith(
                expect.objectContaining({
                    defaultDocument: initialContent,
                })
            );
        });


        it("should pass correct namespace to useSocketConnection", () => {
            renderHook(() => useFormCollaboration(defaultParams));

            expect(useSocketConnection).toHaveBeenCalledWith(
                `/formCollaboration/${defaultParams.collaborationId}`
            );
        });

    });


    // ────────────────────────────────────────────────────────────────
    // 3. Form State Dispatch
    // ────────────────────────────────────────────────────────────────
    describe("Form State Dispatch", () => {

        it("should dispatch SET_RENDERED_FIELDS when document has data", () => {
            vi.mocked(useSharedDocument).mockReturnValue({
                document: testDocument as any,
                updateDocument: mockUpdateDocument,
                presence: mockPresence,
                version: 0,
            });

            renderHook(() => useFormCollaboration(defaultParams));

            expect(mockDispatchForm).toHaveBeenCalledWith({
                type: "SET_RENDERED_FIELDS",
                renderedFields: testDocument.renderedFields,
                collaborators: testDocument.collaborators,
            });
        });


        it("should not dispatch SET_RENDERED_FIELDS when document is null", () => {
            vi.mocked(useSharedDocument).mockReturnValue({
                document: null as any,
                updateDocument: mockUpdateDocument,
                presence: mockPresence,
                version: 0,
            });

            renderHook(() => useFormCollaboration(defaultParams));

            expect(mockDispatchForm).not.toHaveBeenCalledWith(
                expect.objectContaining({ type: "SET_RENDERED_FIELDS" })
            );
        });


        it("should not dispatch SET_RENDERED_FIELDS when renderedFields is missing", () => {
            const docWithoutFields = {
                _hid: "Test.1",
                collaborators: [],
            } as any;

            vi.mocked(useSharedDocument).mockReturnValue({
                document: docWithoutFields,
                updateDocument: mockUpdateDocument,
                presence: mockPresence,
                version: 0,
            });

            renderHook(() => useFormCollaboration(defaultParams));

            expect(mockDispatchForm).not.toHaveBeenCalledWith(
                expect.objectContaining({ type: "SET_RENDERED_FIELDS" })
            );
        });


        it("should dispatch SET_PRESENCE with presence data", () => {
            vi.mocked(useSharedDocument).mockReturnValue({
                document: null as any,
                updateDocument: mockUpdateDocument,
                presence: testPresence,
                version: 0,
            });

            renderHook(() => useFormCollaboration(defaultParams));

            expect(mockDispatchForm).toHaveBeenCalledWith({
                type: "SET_PRESENCE",
                users: testPresence,
            });
        });


        it("should dispatch SET_RENDERED_FIELDS when document updates", () => {
            vi.mocked(useSharedDocument).mockReturnValue({
                document: null as any,
                updateDocument: mockUpdateDocument,
                presence: [],
                version: 0,
            });

            const { rerender } = renderHook(() => useFormCollaboration(defaultParams));

            expect(mockDispatchForm).not.toHaveBeenCalledWith(
                expect.objectContaining({ type: "SET_RENDERED_FIELDS" })
            );

            vi.mocked(useSharedDocument).mockReturnValue({
                document: testDocument as any,
                updateDocument: mockUpdateDocument,
                presence: [],
                version: 1,
            });

            rerender();

            expect(mockDispatchForm).toHaveBeenCalledWith({
                type: "SET_RENDERED_FIELDS",
                renderedFields: testDocument.renderedFields,
                collaborators: testDocument.collaborators,
            });
        });

    });


    // ────────────────────────────────────────────────────────────────
    // 4. Form onChange → updateDocument
    // ────────────────────────────────────────────────────────────────
    describe("Form onChange → updateDocument", () => {

        it("should register a callback with useFormOnChange", () => {
            renderHook(() => useFormCollaboration(defaultParams));

            expect(useFormOnChange).toHaveBeenCalledWith(expect.any(Function));
            expect(mockFormOnChangeCallback).not.toBeNull();
        });


        it("should call updateDocument when form state changes", () => {
            renderHook(() => useFormCollaboration(defaultParams));

            const formState = {
                renderedFields: testRenderedFields,
                collaborators: [{ user: testUser }],
            };

            act(() => {
                mockFormOnChangeCallback!(formState);
            });

            expect(mockUpdateDocument).toHaveBeenCalledTimes(1);
        });


        it("should pass renderedFields and collaborators to updateDocument", () => {
            renderHook(() => useFormCollaboration(defaultParams));

            const updatedRenderedFields = {
                ...testRenderedFields,
                title: { ...testRenderedFields.title, value: "Updated" },
            };
            const updatedCollaborators = [{ user: testUser, lastSeen: new Date() }];

            const formState = {
                renderedFields: updatedRenderedFields,
                collaborators: updatedCollaborators,
            };

            act(() => {
                mockFormOnChangeCallback!(formState);
            });

            // updateDocument receives a mutator function; verify it was called
            expect(mockUpdateDocument).toHaveBeenCalledTimes(1);
            const updater = mockUpdateDocument.mock.calls[0][0];

            // Execute the updater on a mock doc to verify it sets the right fields
            const mockDoc: any = { renderedFields: {}, collaborators: [] };
            updater(mockDoc);

            expect(mockDoc.renderedFields).toBe(updatedRenderedFields);
            expect(mockDoc.collaborators).toBe(updatedCollaborators);
        });

    });


    // ────────────────────────────────────────────────────────────────
    // 5. setValues (Backend set-values Event)
    // ────────────────────────────────────────────────────────────────
    describe("setValues", () => {

        it("should emit set-values event with provided values", () => {
            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            act(() => {
                result.current.setValues({ title: "New Title" });
            });

            expect(mockEmit).toHaveBeenCalledWith("set-values", { title: "New Title" });
        });


        it("should emit set-values with multiple field values", () => {
            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            act(() => {
                result.current.setValues({ title: "New Title", description: "New Desc" });
            });

            expect(mockEmit).toHaveBeenCalledWith("set-values", {
                title: "New Title",
                description: "New Desc",
            });
        });


        it("should call emit exactly once per setValues call", () => {
            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            act(() => {
                result.current.setValues({ title: "A" });
                result.current.setValues({ title: "B" });
                result.current.setValues({ title: "C" });
            });

            const setValuesCalls = mockEmit.mock.calls.filter(
                (c: any) => c[0] === "set-values"
            );
            expect(setValuesCalls).toHaveLength(3);
        });

    });


    // ────────────────────────────────────────────────────────────────
    // 6. Function Call Counting
    // ────────────────────────────────────────────────────────────────
    describe("Function Call Counting", () => {

        it("should dispatch SET_RENDERED_FIELDS exactly once per document update", () => {
            vi.mocked(useSharedDocument).mockReturnValue({
                document: testDocument as any,
                updateDocument: mockUpdateDocument,
                presence: [],
                version: 0,
            });

            renderHook(() => useFormCollaboration(defaultParams));

            const renderedFieldsCalls = mockDispatchForm.mock.calls.filter(
                (c: any) => c[0]?.type === "SET_RENDERED_FIELDS"
            );
            expect(renderedFieldsCalls).toHaveLength(1);
        });


        it("should dispatch SET_PRESENCE exactly once per presence update", () => {
            vi.mocked(useSharedDocument).mockReturnValue({
                document: null as any,
                updateDocument: mockUpdateDocument,
                presence: testPresence,
                version: 0,
            });

            renderHook(() => useFormCollaboration(defaultParams));

            const presenceCalls = mockDispatchForm.mock.calls.filter(
                (c: any) => c[0]?.type === "SET_PRESENCE"
            );
            expect(presenceCalls).toHaveLength(1);
        });


        it("should call updateDocument exactly once per form onChange", () => {
            renderHook(() => useFormCollaboration(defaultParams));

            const formState = {
                renderedFields: testRenderedFields,
                collaborators: [],
            };

            act(() => {
                mockFormOnChangeCallback!(formState);
            });

            expect(mockUpdateDocument).toHaveBeenCalledTimes(1);
        });

    });


    // ────────────────────────────────────────────────────────────────
    // 7. Interface / Type Alignment with Backend
    // ────────────────────────────────────────────────────────────────
    describe("Interface Alignment with Backend", () => {

        it("should accept IFormCollaborationDocument shape with all backend fields", () => {
            const backendLikeDocument: IFormCollaborationDocument = {
                _hid: "FormCollaborationData.123",
                renderedFields: testRenderedFields as any,
                collaborators: [{ user: testUser, lastSeen: new Date() }],
                initialContent: { _hid: "Content.1", title: "Hello" },
            };

            vi.mocked(useSharedDocument).mockReturnValue({
                document: backendLikeDocument as any,
                updateDocument: mockUpdateDocument,
                presence: testPresence,
                version: 5,
            });

            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            expect(result.current.document).toEqual(backendLikeDocument);
            expect(result.current.document.collaborators[0]).toHaveProperty("lastSeen");
            expect(result.current.document).toHaveProperty("initialContent");
        });


        it("should work without optional _hid field", () => {
            const docWithoutHid: IFormCollaborationDocument = {
                renderedFields: testRenderedFields as any,
                collaborators: [],
            };

            vi.mocked(useSharedDocument).mockReturnValue({
                document: docWithoutHid as any,
                updateDocument: mockUpdateDocument,
                presence: [],
                version: 0,
            });

            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            expect(result.current.document).toEqual(docWithoutHid);
        });


        it("presence should include lastSeen from ISyncDocumentPresent", () => {
            const now = new Date();
            const presenceWithLastSeen: ISyncDocumentPresent[] = [
                { user: testUser as any, lastSeen: now },
            ];

            vi.mocked(useSharedDocument).mockReturnValue({
                document: null as any,
                updateDocument: mockUpdateDocument,
                presence: presenceWithLastSeen,
                version: 0,
            });

            const { result } = renderHook(() => useFormCollaboration(defaultParams));

            expect(result.current.presence[0].lastSeen).toBe(now);
            expect(result.current.presence[0].user._hid).toBe("User.1");
        });

    });

});
