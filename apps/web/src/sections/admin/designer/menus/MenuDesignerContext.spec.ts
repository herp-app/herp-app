import { describe, it, expect } from "vitest";
import type { IMenuDesignerState, MenuDesignerAction } from "./MenuDesignerContext";
import { menuDesignerReducer, menuDesignerHistoryReducer } from "./MenuDesignerContext";
import type { IMenu, IPersona } from "herp-types";

// ── Helpers ────────────────────────────────────────────────────────────────

function createState(overrides: Partial<IMenuDesignerState> = {}): IMenuDesignerState {
    return {
        personas: [],
        menus: [],
        deletedPersonaIds: [],
        deletedMenuIds: [],
        menuErrors: {},
        newMenuIds: [],
        ...overrides,
    };
}

function createPersona(id: string, overrides: Partial<IPersona> = {}): IPersona {
    return {
        _hid: id,
        type: "persona",
        bundle: "Bundle.1",
        name: `persona-${id}`,
        label: `Persona ${id}`,
        icon: "person",
        color: "#000",
        primaryMenu: `Menu.${id}`,
        weight: 0,
        ...overrides,
    } as IPersona;
}

function createMenu(id: string, overrides: Partial<IMenu> = {}): IMenu {
    return {
        _hid: id,
        type: "menu",
        bundle: "Bundle.1",
        name: `menu-${id}`,
        label: `Menu ${id}`,
        weight: 0,
        action: {},
        ...overrides,
    } as IMenu;
}

function createHistoryState(state: IMenuDesignerState) {
    return {
        past: [] as IMenuDesignerState[],
        present: state,
        future: [] as IMenuDesignerState[],
    };
}


// ── Inner Reducer Tests ────────────────────────────────────────────────────

describe("MenuDesignerContext innerReducer", () => {

    // ── Persona ────────────────────────────────────────────────────────

    describe("PERSONA_ADD", () => {
        it("should add a persona", () => {
            const state = createState();
            const persona = createPersona("p1");

            const result = menuDesignerReducer(state, { type: "PERSONA_ADD", persona });

            expect(result.personas).toHaveLength(1);
            expect(result.personas[0]._hid).toBe("p1");
        });
    });

    describe("PERSONA_UPDATE", () => {
        it("should update an existing persona", () => {
            const state = createState({ personas: [createPersona("p1")] });

            const result = menuDesignerReducer(state, {
                type: "PERSONA_UPDATE",
                id: "p1",
                persona: { label: "Updated" },
            });

            expect(result.personas[0].label).toBe("Updated");
            expect(result.personas[0].name).toBe("persona-p1"); // preserved
        });

        it("should be a no-op for nonexistent id", () => {
            const state = createState({ personas: [createPersona("p1")] });

            const result = menuDesignerReducer(state, {
                type: "PERSONA_UPDATE",
                id: "nonexistent",
                persona: { label: "Updated" },
            });

            expect(result.personas[0].label).toBe("Persona p1");
        });
    });

    describe("PERSONA_DELETE", () => {
        it("should delete a persona and track it", () => {
            const state = createState({ personas: [createPersona("p1"), createPersona("p2")] });

            const result = menuDesignerReducer(state, { type: "PERSONA_DELETE", id: "p1" });

            expect(result.personas).toHaveLength(1);
            expect(result.personas[0]._hid).toBe("p2");
            expect(result.deletedPersonaIds).toContain("p1");
        });

        it("should also delete menus belonging to the persona", () => {
            const persona = createPersona("p1", { primaryMenu: "Menu.root" });
            const menus = [
                createMenu("m1", { parent: "Menu.root" }),
                createMenu("m2", { parent: "m1" }),
                createMenu("m3", { parent: "other-root" }), // different persona
            ];
            const state = createState({ personas: [persona], menus });

            const result = menuDesignerReducer(state, { type: "PERSONA_DELETE", id: "p1" });

            expect(result.menus).toHaveLength(1);
            expect(result.menus[0]._hid).toBe("m3");
            expect(result.deletedMenuIds).toContain("m1");
            expect(result.deletedMenuIds).toContain("m2");
        });

        it("should clear selection if deleted persona was selected", () => {
            const state = createState({
                personas: [createPersona("p1")],
                selectedPersonaId: "p1",
                selectedMenuId: "m1",
            });

            const result = menuDesignerReducer(state, { type: "PERSONA_DELETE", id: "p1" });

            expect(result.selectedPersonaId).toBeUndefined();
            expect(result.selectedMenuId).toBeUndefined();
        });
    });

    describe("PERSONA_REORDER", () => {
        it("should move a persona and update weights", () => {
            const state = createState({
                personas: [
                    createPersona("p1", { weight: 0 }),
                    createPersona("p2", { weight: 1 }),
                    createPersona("p3", { weight: 2 }),
                ],
            });

            const result = menuDesignerReducer(state, {
                type: "PERSONA_REORDER",
                fromIndex: 2,
                toIndex: 0,
            });

            expect(result.personas.map(p => p._hid)).toEqual(["p3", "p1", "p2"]);
            expect(result.personas.map(p => p.weight)).toEqual([0, 1, 2]);
        });

        it("should be a no-op for out-of-bounds indices", () => {
            const state = createState({
                personas: [createPersona("p1"), createPersona("p2")],
            });

            const result = menuDesignerReducer(state, {
                type: "PERSONA_REORDER",
                fromIndex: 0,
                toIndex: 5,
            });

            expect(result.personas.map(p => p._hid)).toEqual(["p1", "p2"]);
        });
    });


    // ── Menu ───────────────────────────────────────────────────────────

    describe("MENU_ADD", () => {
        it("should add a menu", () => {
            const state = createState();
            const menu = createMenu("m1");

            const result = menuDesignerReducer(state, { type: "MENU_ADD", menu });

            expect(result.menus).toHaveLength(1);
            expect(result.menus[0]._hid).toBe("m1");
        });
    });

    describe("MENU_UPDATE", () => {
        it("should update an existing menu", () => {
            const state = createState({ menus: [createMenu("m1")] });

            const result = menuDesignerReducer(state, {
                type: "MENU_UPDATE",
                id: "m1",
                menu: { label: "Updated Menu" },
            });

            expect(result.menus[0].label).toBe("Updated Menu");
            expect(result.menus[0].name).toBe("menu-m1"); // preserved
        });

        it("should be a no-op for nonexistent id", () => {
            const state = createState({ menus: [createMenu("m1")] });

            const result = menuDesignerReducer(state, {
                type: "MENU_UPDATE",
                id: "nonexistent",
                menu: { label: "Updated" },
            });

            expect(result.menus[0].label).toBe("Menu m1");
        });
    });

    describe("MENU_DELETE", () => {
        it("should delete a menu and its descendants", () => {
            const menus = [
                createMenu("m1", { parent: "root" }),
                createMenu("m2", { parent: "m1" }),
                createMenu("m3", { parent: "m2" }),
                createMenu("m4", { parent: "root" }),
            ];
            const state = createState({ menus });

            const result = menuDesignerReducer(state, { type: "MENU_DELETE", id: "m1" });

            expect(result.menus).toHaveLength(1);
            expect(result.menus[0]._hid).toBe("m4");
            expect(result.deletedMenuIds).toContain("m1");
            expect(result.deletedMenuIds).toContain("m2");
            expect(result.deletedMenuIds).toContain("m3");
        });

        it("should clear selection if deleted menu was selected", () => {
            const state = createState({
                menus: [createMenu("m1")],
                selectedMenuId: "m1",
            });

            const result = menuDesignerReducer(state, { type: "MENU_DELETE", id: "m1" });

            expect(result.selectedMenuId).toBeUndefined();
        });

        it("should clear selection if a descendant was selected", () => {
            const menus = [
                createMenu("m1", { parent: "root" }),
                createMenu("m2", { parent: "m1" }),
            ];
            const state = createState({ menus, selectedMenuId: "m2" });

            const result = menuDesignerReducer(state, { type: "MENU_DELETE", id: "m1" });

            expect(result.selectedMenuId).toBeUndefined();
        });
    });

    describe("MENU_MOVE", () => {
        it("should move a menu to a new parent and update weights", () => {
            const menus = [
                createMenu("m1", { parent: "root", weight: 0 }),
                createMenu("m2", { parent: "root", weight: 1 }),
                createMenu("m3", { parent: "other", weight: 0 }),
            ];
            const state = createState({ menus });

            const result = menuDesignerReducer(state, {
                type: "MENU_MOVE",
                menuId: "m1",
                newParent: "other",
                newIndex: 1,
            });

            const movedMenu = result.menus.find(m => m._hid === "m1")!;
            expect(movedMenu.parent).toBe("other");
        });

        it("should reorder within the same parent", () => {
            const menus = [
                createMenu("m1", { parent: "root", weight: 0 }),
                createMenu("m2", { parent: "root", weight: 1 }),
                createMenu("m3", { parent: "root", weight: 2 }),
            ];
            const state = createState({ menus });

            const result = menuDesignerReducer(state, {
                type: "MENU_MOVE",
                menuId: "m3",
                newParent: "root",
                newIndex: 0,
            });

            const siblings = result.menus
                .filter(m => m.parent === "root")
                .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));
            expect(siblings.map(m => m._hid)).toEqual(["m3", "m1", "m2"]);
        });
    });


    // ── UI ──────────────────────────────────────────────────────────────

    describe("SELECT_PERSONA", () => {
        it("should set selectedPersonaId and clear selectedMenuId", () => {
            const state = createState({ selectedMenuId: "m1" });

            const result = menuDesignerReducer(state, { type: "SELECT_PERSONA", id: "p1" });

            expect(result.selectedPersonaId).toBe("p1");
            expect(result.selectedMenuId).toBeUndefined();
        });
    });

    describe("SELECT_MENU", () => {
        it("should set selectedMenuId", () => {
            const state = createState();

            const result = menuDesignerReducer(state, { type: "SELECT_MENU", id: "m1" });

            expect(result.selectedMenuId).toBe("m1");
        });
    });

    describe("DESELECT", () => {
        it("should clear both selections", () => {
            const state = createState({ selectedPersonaId: "p1", selectedMenuId: "m1" });

            const result = menuDesignerReducer(state, { type: "DESELECT" });

            expect(result.selectedPersonaId).toBeUndefined();
            expect(result.selectedMenuId).toBeUndefined();
        });
    });


    // ── Immutability ───────────────────────────────────────────────────

    describe("immutability", () => {
        it("should not mutate the original state", () => {
            const state = createState({ personas: [createPersona("p1")] });

            const result = menuDesignerReducer(state, { type: "PERSONA_DELETE", id: "p1" });

            expect(state.personas).toHaveLength(1);
            expect(result.personas).toHaveLength(0);
        });
    });
});


// ── History Reducer Tests ──────────────────────────────────────────────────

describe("MenuDesignerContext historyReducer", () => {

    describe("UNDO", () => {
        it("should restore previous state", () => {
            const past = createState({ personas: [createPersona("p1")] });
            const present = createState({ personas: [] });
            const historyState = { past: [past], present, future: [] };

            const result = menuDesignerHistoryReducer(historyState, { type: "UNDO" });

            expect(result.present.personas).toHaveLength(1);
            expect(result.past).toHaveLength(0);
            expect(result.future).toHaveLength(1);
        });

        it("should be a no-op when past is empty", () => {
            const historyState = createHistoryState(createState());

            const result = menuDesignerHistoryReducer(historyState, { type: "UNDO" });

            expect(result).toBe(historyState);
        });

        it("should preserve UI selection state across undo", () => {
            const past = createState({ personas: [createPersona("p1")] });
            const present = createState({
                personas: [],
                selectedPersonaId: "p2",
                selectedMenuId: "m1",
            });
            const historyState = { past: [past], present, future: [] };

            const result = menuDesignerHistoryReducer(historyState, { type: "UNDO" });

            expect(result.present.selectedPersonaId).toBe("p2");
            expect(result.present.selectedMenuId).toBe("m1");
        });
    });

    describe("REDO", () => {
        it("should restore next state", () => {
            const present = createState({ personas: [] });
            const futureState = createState({ personas: [createPersona("p1")] });
            const historyState = { past: [], present, future: [futureState] };

            const result = menuDesignerHistoryReducer(historyState, { type: "REDO" });

            expect(result.present.personas).toHaveLength(1);
            expect(result.past).toHaveLength(1);
            expect(result.future).toHaveLength(0);
        });

        it("should be a no-op when future is empty", () => {
            const historyState = createHistoryState(createState());

            const result = menuDesignerHistoryReducer(historyState, { type: "REDO" });

            expect(result).toBe(historyState);
        });
    });

    describe("history tracking", () => {
        it("should push to history on mutating actions", () => {
            const initial = createState();
            const historyState = createHistoryState(initial);
            const persona = createPersona("p1");

            const result = menuDesignerHistoryReducer(historyState, {
                type: "PERSONA_ADD",
                persona,
            });

            expect(result.past).toHaveLength(1);
            expect(result.present.personas).toHaveLength(1);
            expect(result.future).toHaveLength(0);
        });

        it("should NOT push to history on UI actions", () => {
            const initial = createState();
            const historyState = createHistoryState(initial);

            const result = menuDesignerHistoryReducer(historyState, {
                type: "SELECT_PERSONA",
                id: "p1",
            });

            expect(result.past).toHaveLength(0);
            expect(result.present.selectedPersonaId).toBe("p1");
        });

        it("should clear future on new mutating action", () => {
            const present = createState({ personas: [createPersona("p1")] });
            const futureState = createState({ personas: [createPersona("p1"), createPersona("p2")] });
            const historyState = { past: [], present, future: [futureState] };

            const result = menuDesignerHistoryReducer(historyState, {
                type: "PERSONA_ADD",
                persona: createPersona("p3"),
            });

            expect(result.future).toHaveLength(0);
        });

        it("should support multiple undo/redo cycles", () => {
            let historyState = createHistoryState(createState());

            // Add p1
            historyState = menuDesignerHistoryReducer(historyState, {
                type: "PERSONA_ADD",
                persona: createPersona("p1"),
            });
            expect(historyState.present.personas).toHaveLength(1);

            // Add p2
            historyState = menuDesignerHistoryReducer(historyState, {
                type: "PERSONA_ADD",
                persona: createPersona("p2"),
            });
            expect(historyState.present.personas).toHaveLength(2);

            // Undo -> 1 persona
            historyState = menuDesignerHistoryReducer(historyState, { type: "UNDO" });
            expect(historyState.present.personas).toHaveLength(1);

            // Undo -> 0 personas
            historyState = menuDesignerHistoryReducer(historyState, { type: "UNDO" });
            expect(historyState.present.personas).toHaveLength(0);

            // Redo -> 1 persona
            historyState = menuDesignerHistoryReducer(historyState, { type: "REDO" });
            expect(historyState.present.personas).toHaveLength(1);

            // Redo -> 2 personas
            historyState = menuDesignerHistoryReducer(historyState, { type: "REDO" });
            expect(historyState.present.personas).toHaveLength(2);
        });
    });
});


