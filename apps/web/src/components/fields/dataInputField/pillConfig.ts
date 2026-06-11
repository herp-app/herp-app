import type { ExpressionType } from "herp-expressions";
import DataObjectIcon from '@mui/icons-material/DataObject';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import TagIcon from '@mui/icons-material/Tag';
import SettingsIcon from '@mui/icons-material/Settings';
import CasinoIcon from '@mui/icons-material/Casino';
import PersonIcon from '@mui/icons-material/Person';
import AlternateEmailIcon from '@mui/icons-material/AlternateEmail';
import LinkIcon from '@mui/icons-material/Link';
import MenuOpenIcon from '@mui/icons-material/MenuOpen';
import TranslateIcon from '@mui/icons-material/Translate';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import type { SvgIconComponent } from "@mui/icons-material";

export interface PillStyle {
    color: string;
    icon: SvgIconComponent;
    label: string;
}

const pillConfig: Record<Exclude<ExpressionType, 'text' | 'depending'>, PillStyle> = {
    context:     { color: '#1976d2', icon: DataObjectIcon,     label: 'Context' },
    config:      { color: '#7b1fa2', icon: SettingsIcon,       label: 'Config' },
    date:        { color: '#f9a825', icon: CalendarMonthIcon,  label: 'Date' },
    index:       { color: '#2e7d32', icon: TagIcon,            label: 'Index' },
    parentIndex: { color: '#558b2f', icon: AccountTreeIcon,    label: 'Parent Index' },
    generate:    { color: '#e65100', icon: CasinoIcon,         label: 'Generate' },
    user:        { color: '#c62828', icon: PersonIcon,          label: 'User' },
    mention:     { color: 'primary.main', icon: AlternateEmailIcon,  label: 'Mention' },
    link:        { color: '#0277bd', icon: LinkIcon,            label: 'Link' },
    menuLink:    { color: '#00838f', icon: MenuOpenIcon,        label: 'Menu Link' },
    translation: { color: '#4527a0', icon: TranslateIcon,      label: 'Translation' },
    translate:   { color: '#4527a0', icon: TranslateIcon,      label: 'Translate' },
};

export default pillConfig;
