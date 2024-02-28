import { Routes, Route } from "react-router-dom";
import { CircularProgress } from '@mui/material';
import HomeSection from '../sections/user/HomeSection';
import ComponentSelector from './ComponentSelector';
import AdminSection from "../sections/admin/AdminSection";
import { useMenuState } from "../components/menus/MenuContext";

const Routing = () => {
    const {menus} = useMenuState();

    if (!menus) {
        return <CircularProgress size={60} />;
    }

    return <Routes>
        <Route path="/" element={<HomeSection />} />
        <Route path="/admin" element={<AdminSection />} />
        <Route path="/*" element={<><ComponentSelector /></>} />
    </Routes>;
    
    

};

export default Routing;