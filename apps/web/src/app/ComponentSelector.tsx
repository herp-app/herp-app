
import type { IMenuAction } from 'herp-types';
import EntitySection from '../sections/user/EntitySection';
import FormSection from '../sections/user/FormSection';
import AdminRouting from '../sections/admin/AdminRouting';
import ViewSection from '../sections/user/ViewSection';
import { useDataContextById } from "./dataContext/DataContext";
import HomeSection from '../sections/user/HomeSection';


export default function ComponentSelector() {
    const action = useDataContextById<IMenuAction & {_hid: string }>("action");

    if (action) {
        const link = action.link ? action.link
            : action.edit ? action.edit
            : undefined;

        // Use this entity link to show menu summary till the dashboard feature is available
        if (link && link._hid === "Entity.60225caf44a0b4492923d4f3") {
            return <HomeSection />
        }

        if (link) {
            switch(link.type) {
                case "entity":
                    return <EntitySection entity={link as any} />
                case "form":
                    return <FormSection form={link as any} key={link._hid.toString()} />;
                case "view":
                    return <ViewSection view={link as any} key={link._hid.toString()} />;
                case "admin":
                    return <AdminRouting link={link}  />
            }
        }
        return <>The ElementLoader should load:<br /> {JSON.stringify(link)}</>
    }

    return <>{JSON.stringify(action)}</>;
}