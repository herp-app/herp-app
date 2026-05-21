import type { PillSelectorProps } from "./PillSelector";
import type { ExpressionType } from "herp-expressions";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { Box, Typography } from "@mui/material";
import CasinoIcon from '@mui/icons-material/Casino';
import TagIcon from '@mui/icons-material/Tag';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import SettingsIcon from '@mui/icons-material/Settings';
import { INSERT_INDEX_COMMAND } from "../plugins/IndexPlugin";
import { INSERT_CONFIG_COMMAND } from "../plugins/ConfigPlugin";
import { INSERT_GENERATE_COMMAND } from "../plugins/GeneratePlugin";
import { INSERT_PARENT_INDEX_COMMAND } from "../plugins/ParentIndexPlugin";
import pillConfig from "../pillConfig";

type UtilOptionDef = {
    label: string;
    expressionType: ExpressionType;
    icon: React.ElementType;
    action: () => void;
};

export default function PillUtilsSelect(props: PillSelectorProps) {
    const { query, expressions, scope } = props;
    const [editor] = useLexicalComposerContext();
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
                        <Typography variant="body2">{label}</Typography>
                    </Box>
                );
            })}
        </Box>
    );
}
