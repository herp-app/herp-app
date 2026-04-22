import { Routes, Route } from "react-router-dom";
import { CircularProgress } from '@mui/material';
import HomeSection from '../sections/user/HomeSection';
import ComponentSelector from './ComponentSelector';
import AdminSection from "../sections/admin/AdminSection";
import { useAtomValue } from "jotai";
import { menusAtom } from "../components/menus/MenuContext";
import TestSection from "../sections/user/TestSection";
import SystemLogMessagesPage from "../components/systemLogMessages/SystemLogMessagesPage";

const Routing = () => {
    const menus = useAtomValue(menusAtom);

    if (!menus) {
        return <CircularProgress size={60} />;
    }


    return <Routes>
        <Route path="/" element={<HomeSection />} />
        <Route path="/test" element={<TestSection />} />
        <Route path="/logs" element={<SystemLogMessagesPage />} />
        <Route path="/admin" element={<AdminSection />} />
        <Route path="/*" element={<><ComponentSelector /></>} />
    </Routes>;
    
    

};

export default Routing;