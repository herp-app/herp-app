import type { PillSelectorProps } from "./PillSelector";
import { Text } from "herp-ui";
import type { ExpressionType } from "herp-expressions";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { Box } from "@mui/material";
import { useState } from "react";
import CasinoIcon from '@mui/icons-material/Casino';
import TagIcon from '@mui/icons-material/Tag';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import SettingsIcon from '@mui/icons-material/Settings';
import MenuOpenIcon from '@mui/icons-material/MenuOpen';
import TranslateIcon from '@mui/icons-material/Translate';
import { INSERT_INDEX_COMMAND } from "../plugins/IndexPlugin";
import { INSERT_CONFIG_COMMAND } from "../plugins/ConfigPlugin";
import { INSERT_GENERATE_COMMAND } from "../plugins/GeneratePlugin";
import { INSERT_PARENT_INDEX_COMMAND } from "../plugins/ParentIndexPlugin";
import { INSERT_MENU_LINK_COMMAND } from "../plugins/MenuLinkPlugin";
import { INSERT_TRANSLATE_COMMAND } from "../plugins/TranslatePlugin";
import pillConfig from "../pillConfig";
import MenuChooser from "../../../menus/MenuChooser";
import useConfiguration from "../../../../utils/useConfiguration";
import type { IMenu } from "herp-types";
import { getHid } from "../../../../utils/helper";

/**
 * @file Utility pill picker of the pill selector: inserts helper pills (index, config, generate,
 * parent index, menu link picked through the MenuChooser).
 */

type UtilOptionDef = {
    label: string;
    expressionType: ExpressionType;
    icon: React.ElementType;
    action: () => void;
};

export default function PillUtilsSelect(props: PillSelectorProps) {
    const { query, expressions, scope } = props;
    const [editor] = useLexicalComposerContext();
    const [chooserOpen, setChooserOpen] = useState(false);
    const { data: menus } = useConfiguration<IMenu[]>(chooserOpen ? '/menus' : undefined);
    const queryLower = query?.toLowerCase() ?? '';
    const fieldAllowed = expressions?.allowed;
    const scopeAllowed = scope?.pillTypes;
    // Field-level and scope-level allowlists AND together; either being
    // undefined means "no restriction from that layer".
    const allowed: ExpressionType[] | undefined = (!fieldAllowed && !scopeAllowed)
        ? undefined
        : fieldAllowed && scopeAllowed
            ? fieldAllowed.filter(t => scopeAllowed.includes(t))
            : (fieldAllowed ?? scopeAllowed);

    const handleMenuPick = (menuHid: string) => {
        // Default text = the menu's label so the inserted pill is
        // self-explanatory. The user can edit it inline via the pill's
        // gear toggle. Style defaults to 'link' (inline text link).
        const picked = (menus ?? []).find(m => getHid(m._hid) === menuHid);
        const text = picked?.label ?? '';
        editor.dispatchCommand(INSERT_MENU_LINK_COMMAND, {
            menuHid,
            text,
            style: 'link',
        });
        setChooserOpen(false);
    };

    const options: UtilOptionDef[] = [];

    if (!allowed || allowed.includes('index')) {
        options.push({
            label: 'Index (counter)',
            expressionType: 'index',
            icon: TagIcon,
            action: () => editor.dispatchCommand(INSERT_INDEX_COMMAND, { indexName: 'default', length: 4 }),
        });
    }
    if (!allowed || allowed.includes('parentIndex')) {
        options.push({
            label: 'Parent Index',
            expressionType: 'parentIndex',
            icon: AccountTreeIcon,
            action: () => editor.dispatchCommand(INSERT_PARENT_INDEX_COMMAND, { length: 4 }),
        });
    }
    if (!allowed || allowed.includes('generate')) {
        options.push({
            label: 'Generate (random)',
            expressionType: 'generate',
            icon: CasinoIcon,
            action: () => editor.dispatchCommand(INSERT_GENERATE_COMMAND, { length: 8, characters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789' }),
        });
    }
    if (!allowed || allowed.includes('config')) {
        options.push({
            label: 'Config value',
            expressionType: 'config',
            icon: SettingsIcon,
            action: () => editor.dispatchCommand(INSERT_CONFIG_COMMAND, { path: 'key' }),
        });
    }
    if (!allowed || allowed.includes('menuLink')) {
        options.push({
            label: 'Menu link',
            expressionType: 'menuLink',
            icon: MenuOpenIcon,
            // Opens MenuChooser; INSERT_MENU_LINK_COMMAND fires on Apply
            // via the chooser's `onSelect` callback (`handleMenuPick`).
            action: () => setChooserOpen(true),
        });
    }
    if (!allowed || allowed.includes('translate')) {
        options.push({
            label: 'Translate text',
            expressionType: 'translate',
            icon: TranslateIcon,
            action: () => editor.dispatchCommand(INSERT_TRANSLATE_COMMAND, { text: '', replacer: {} }),
        });
    }

    const filtered = queryLower
        ? options.filter(({ label, expressionType }) => label.toLowerCase().includes(queryLower) || expressionType.toLowerCase().includes(queryLower))
        : options;

    if (filtered.length === 0) return null;

    return (
        <Box>
            {filtered.map(({ label, expressionType, action, icon: Icon }) => {
                const config = pillConfig[expressionType as keyof typeof pillConfig];
                return (
                    <Box
                        key={expressionType}
                        onClick={action}
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1,
                            px: 1.5,
                            py: 0.8,
                            cursor: 'pointer',
                            borderRadius: 1,
                            '&:hover': { backgroundColor: 'action.hover' },
                        }}
                    >
                        <Icon sx={{ fontSize: '1.2em', color: config?.color }} />
                        <Text variant="body2">{label}</Text>
                    </Box>
                );
            })}
            <MenuChooser
                open={chooserOpen}
                onClose={() => setChooserOpen(false)}
                onSelect={handleMenuPick}
                title="Pick menu to link"
            />
        </Box>
    );
}
