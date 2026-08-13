import type { IMenuAction } from 'herp-types';
import EntitySection from '../sections/user/EntitySection';
import FormSection from '../sections/user/FormSection';
import DisplaySection from '../sections/user/DisplaySection';
import DashboardSection from '../sections/user/DashboardSection';
import AdminRouting from '../sections/admin/AdminRouting';
import ViewSection from '../sections/user/ViewSection';
import HomeSection from '../sections/user/HomeSection';
import TestSection from '../sections/user/TestSection';
import SystemLogMessagesPage from '../components/systemLogMessages/SystemLogMessagesPage';
import ProfileSection from '../sections/user/ProfileSection';
import { useDataContextById } from "./dataContext/DataContext";

/**
 * Renders a tab's content based on its DataContext action.
 *
 * Supports three action kinds:
 * - link / edit: standard menu-driven navigation to a view/form/entity/admin target.
 * - custom:      hardcoded special pages (admin dashboard, profile, logs, test, ...)
 *                identified by a string identifier. Useful for pages that don't fit the
 *                regular entity/view/form model.
 */
export default function ComponentSelector() {
    const action = useDataContextById<IMenuAction & { _hid: string }>("action");

    // Custom identifier takes precedence (e.g. "profile", "logs", "test"). The admin landing
    // page is a real dashboard now (the "Admin" menu links to ADMIN_DASHBOARD_HID), handled by
    // the link branch below — no custom "adminMain" page anymore.
    if (action?.custom) {
        switch (action.custom) {
            case "logs":
                return <SystemLogMessagesPage />;
            case "test":
                return <TestSection />;
            case "profile":
                return <ProfileSection />;
        }
    }

    const link = action?.link ? action.link
        : action?.edit ? action.edit
        : action?.display ? action.display
        : undefined;

    // Use this entity link to show menu summary till the dashboard feature is available
    if (link && link._hid === "Entity.60225caf44a0b4492923d4f3") {
        return <HomeSection />;
    }

    if (link) {
        switch (link.type) {
            case "entity":
                return <EntitySection entity={link as any} />;
            case "form":
                return <FormSection form={link as any} key={link._hid.toString()} />;
            case "display":
                return <DisplaySection display={link as any} key={link._hid.toString()} />;
            case "dashboard":
                return <DashboardSection dashboard={link as any} key={link._hid.toString()} />;
            case "view":
                return <ViewSection view={link as any} key={link._hid.toString()} />;
            case "admin":
                return <AdminRouting link={link} />;
        }
    }

    // Fallback: no recognised action -> home
    return <HomeSection />;
}
