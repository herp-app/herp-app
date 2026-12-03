import { createContext, useContext } from "react";
import type { IChatAtoms } from "./chatState.js";

/**
 * @file Hands the atoms of one chat to its parts (message list, composer), so two chats on one page
 * never share their state.
 */

export const ChatAtomsContext = createContext<IChatAtoms | null>(null);

/** The atoms of the chat this component is part of. */
export function useChatAtoms(): IChatAtoms {
    const atoms = useContext(ChatAtomsContext);
    if (!atoms) throw new Error("This component must be inside a chat.");
    return atoms;
}
