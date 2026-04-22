# Context Migration Template: react-tracked -> Jotai

## Pre-Migration Checklist

- [ ] Pattern identifizieren: **Global Singleton (S)** / **Scoped (P)** / **History (H)** / **Hierarchical (D)**
- [ ] Alle Consumer-Dateien finden (`grep` fuer Imports aus diesem Context)
- [ ] Side Effects im Reducer identifizieren (localStorage, axios, etc.) -- muessen raus
- [ ] `getUntrackedObject` / `untrackDeep` Usage identifizieren -- wird entfernt
- [ ] Bestehende Tests pruefen

---

## Schritt 1: Atom Design

> **Wichtig:** Bei react-tracked hat der Proxy automatisch getrackt welche Properties gelesen werden.
> Bei Jotai rendert `useAtomValue(bigAtom)` bei **jeder** Aenderung am Objekt -- egal welches Feld.
> Deshalb muss **vor dem Coding** pro Context der Atom-Baum entworfen werden.

### Analyse-Fragen

1. **Welche State-Felder werden zusammen gelesen UND geschrieben?** -> Diese gehoeren in einen Atom.
2. **Welche Felder werden von vielen Components gelesen aber selten geschrieben?** -> Eigener Atom.
3. **Welche Felder aendern sich mit hoher Frequenz?** (z.B. Cursor-Position, Hover-State) -> Eigener Atom, sonst triggern sie Re-Renders in allen Consumern.
4. **Welche Felder sind voneinander unabhaengig?** (z.B. `selected` vs `query` vs `settings`) -> Separate Atoms.

### Atom-Splitting Strategien

**A) Monolith (sinnvoll bei kleinem State oder wenn alles zusammenhaengt)**
```
serverAvailabilityAtom: { available, retryDelay, nextRetryAt }
```
Nur ein Atom. Passt wenn der State klein ist und Components immer den ganzen State lesen.

**B) Derived Slices (sinnvoll bei mittelgrossem State mit wenigen Hot-Fields)**
```
viewAtom:          { data, query, dataFetching, selected, settings }  <- Reducer-Atom
viewSelectedAtom:  derived -> get(viewAtom).selected                  <- Read-only Slice
viewDataAtom:      derived -> get(viewAtom).data                      <- Read-only Slice
```
Der Root-Atom bleibt ein einzelner Reducer. Derived Atoms vermeiden Re-Renders in Components
die nur Slices lesen. Jotai prueft bei derived Atoms automatisch ob sich der Rueckgabewert
geaendert hat (Referenz-Gleichheit).

**C) Split Atoms (sinnvoll bei grossem State mit unabhaengigen Feldern)**
```
formFieldsAtom:       { [path]: IFormFieldState }    <- Kern-State, Reducer
formPresenceAtom:     IPresence[]                    <- Unabhaengig, hohe Frequenz
formCollaboratorsAtom: ICollaborator[]               <- Unabhaengig
formConfigAtom:       IFormConfiguration             <- Selten aendernd
```
State wird auf mehrere eigenstaendige Atoms aufgeteilt. Maximale Granularitaet.
Components lesen nur die Atoms die sie brauchen.

**D) Hybrid: Reducer + separate Atoms (Empfehlung fuer komplexe Contexts)**
```
// Zusammenhaengender Kern -> Reducer-Atom
tabCoreAtom:          atomWithReducer({ tabs, panels, activePanelId, maximizedPanelId })
// Unabhaengige Felder -> eigene Atoms
tabForPanelAtom(id):  derived -> filtere tabs aus tabCoreAtom fuer panelId
activeTabAtom:        derived -> finde aktiven Tab aus tabCoreAtom
```
Reducer fuer zusammenhaengende Mutations-Logik, separate/derived Atoms fuer unabhaengige
Lese-Pfade.

### Atom Design Vorlage

Fuer jeden Context **vor dem Coding** ausfuellen:

```
Context: [Name]
Pattern: [S / P / H / D]

State-Felder:
  - fieldA: [Lese-Haeufigkeit] / [Schreib-Haeufigkeit] / [abhaengig von ...]
  - fieldB: ...

Atom-Baum:
  xCoreAtom (atomWithReducer):
    - fieldA
    - fieldB
  xSettingsAtom (atom):
    - fieldC
  xFieldAAtom (derived):
    - read-only Slice von xCoreAtom.fieldA

Begruendung: [Warum diese Aufteilung]
```

---

## Schritt 2: Atoms implementieren

### Pattern S -- Global Singleton

Kein Provider noetig. Atoms leben im default Store.

```tsx
// xAtoms.ts
import { atom } from 'jotai';
import { atomWithReducer } from 'jotai/utils';
import { produce } from 'immer';

// --- Types & Actions (unveraendert aus altem Context) ---
type XState = { /* ... */ };
type XAction = { type: 'ACTION_A'; /* ... */ } | { type: 'ACTION_B'; /* ... */ };

const initialState: XState = { /* ... */ };

// --- Reducer (MUSS pure sein -- keine Side Effects!) ---
const reducer = (state: XState, action: XAction): XState => {
    return produce(state, (draft) => {
        switch (action.type) {
            case 'ACTION_A':
                // ...
                break;
        }
    });
};

// --- Atoms (direkt exportieren) ---
export const xAtom = atomWithReducer(initialState, reducer);
xAtom.debugLabel = 'X';

// --- Derived Atoms (laut Atom Design) ---
export const xFieldAtom = atom((get) => get(xAtom).someField);
xFieldAtom.debugLabel = 'X:someField';

// In Components:
// const state = useAtomValue(xAtom);
// const field = useAtomValue(xFieldAtom);   // rendert nur bei field-Aenderung
// const dispatch = useSetAtom(xAtom);
```

**Side Effects gehoeren NICHT in den Reducer:**

```tsx
// localStorage: Write-through Atom
const xBaseAtom = atomWithReducer(initialState, pureReducer);
export const xAtom = atom(
    (get) => get(xBaseAtom),
    (get, set, action: XAction) => {
        set(xBaseAtom, action);
        localStorage.setItem('key', JSON.stringify(get(xBaseAtom)));
    },
);

// API calls: Eigener Action-Atom
export const logoutAtom = atom(null, (_get, set) => {
    axios.post('/logout');
    set(userBaseAtom, { type: 'LOGOUT' });
});
// Im Component: const logout = useSetAtom(logoutAtom);
```

### Pattern P -- Scoped (per Instance)

Provider erstellt isolierten Store pro Instanz.

```tsx
// xAtoms.ts
import React from 'react';
import { createStore, Provider } from 'jotai';
import { atomWithReducer } from 'jotai/utils';

// --- Atom (Template -- Wert wird vom Provider gesetzt) ---
export const xAtom = atomWithReducer<XState, XAction>(
    undefined as unknown as XState,
    reducer,
);
xAtom.debugLabel = 'X';

// Derived Atoms laut Atom Design
export const xFieldAtom = atom((get) => get(xAtom).someField);

// --- Provider ---
export function XProvider({ children, ...props }: XProviderProps) {
    const store = React.useMemo(() => {
        const s = createStore();
        s.set(xAtom, buildInitialState(props) as any);
        return s;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // React Hooks (useContent, useSystemEvents etc.) bleiben hier
    // und dispatchen via store.set(xAtom, action)

    return <Provider store={store}>{children}</Provider>;
}

// In Components:
// const state = useAtomValue(xAtom);     // liest aus naechstem Provider-Store
// const dispatch = useSetAtom(xAtom);
```

### Pattern H -- History (Undo/Redo)

Nutzt `createHistoryAtomStore` fuer den History-Boilerplate.

```tsx
// xDesignerAtoms.ts
import { createHistoryAtomStore } from '../utils/jotai';

const { historyAtom, stateAtom, HistoryProvider } = createHistoryAtomStore({
    innerReducer,
    nonHistoryActions: new Set(['SELECT', 'DESELECT', 'UNDO', 'REDO']),
    preserveOnUndoRedo: ['selectedPath', 'layoutSchema'],
    name: 'XDesigner',
});

export {
    historyAtom as xDesignerAtom,
    stateAtom as xDesignerStateAtom,
    HistoryProvider as XDesignerProvider,
};

// In Components:
// const state = useAtomValue(xDesignerStateAtom);   // { ...present, canUndo, canRedo }
// const dispatch = useSetAtom(xDesignerAtom);        // dispatch({ type: 'UNDO' })
```

---

## Schritt 3: Provider updaten

- **Global (S):** `<XProvider>` aus dem Component Tree entfernen. Atoms nutzen default Store.
- **Scoped (P):** Alten Provider durch neuen Provider ersetzen (gleiche JSX-Struktur).
- **History (H):** Alten Provider durch `HistoryProvider` ersetzen.

---

## Schritt 4: Consumer updaten

1. **Imports umstellen:**
   ```tsx
   // VORHER:
   import { useXState, useXDispatch } from './XContext';
   const state = useXState();
   const dispatch = useXDispatch();

   // NACHHER:
   import { useAtomValue, useSetAtom } from 'jotai';
   import { xAtom, xFieldAtom } from './xAtoms';
   const state = useAtomValue(xAtom);       // oder nur den Slice:
   const field = useAtomValue(xFieldAtom);   // granularer, weniger Re-Renders
   const dispatch = useSetAtom(xAtom);
   ```

2. **`getUntrackedObject` entfernen:**
   ```tsx
   // VORHER:
   const untracked = getUntrackedObject(state) ?? state;
   doSomething(untracked);
   // NACHHER (Jotai State ist plain, kein Proxy):
   doSomething(state);
   ```

3. **`untrackDeep` Aufrufe entfernen:**
   ```tsx
   // VORHER:
   dispatch(untrackDeep(action));
   // NACHHER:
   dispatch(action);
   ```

---

## Schritt 5: Verifizieren

- [ ] Bestehende Tests laufen
- [ ] Keine `react-tracked` oder `use-context-selector` Imports in migrierten Dateien
- [ ] Typecheck passed (`pnpm typecheck`)
- [ ] Manueller Smoke Test des Feature-Bereichs

---

## Haeufige Fehler

1. **Zu wenig Atom-Splitting** -- Wenn ein Component bei jeder State-Aenderung rendert obwohl es nur ein Feld liest, fehlt ein derived/separater Atom
2. **Keine Hooks in `useMemo(() => createStore())`** -- Store-Erstellung muss synchron sein
3. **Derived Atoms sind read-only** -- `useAtomValue` nutzen, nicht `useAtom`
4. **`useSetAtom` liefert stabile Referenz** -- kein zusaetzliches `useCallback` noetig
5. **Fuer scoped Contexts immer `<Provider store={store}>`** -- ohne Provider sind Atoms global
6. **Reducer muss pure sein** -- Side Effects gehoeren in write-through Atoms oder separate Action-Atoms
7. **`atomWithReducer` initial value bei scoped Contexts**: `undefined as unknown as S` als Platzhalter, wird vom Provider ueberschrieben
