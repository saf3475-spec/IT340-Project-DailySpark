import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import MfaSetup from './pages/MfaSetup.jsx';
import MfaVerify from './pages/MfaVerify.jsx';
import Search from './pages/Search.jsx';
import Ask from './pages/Ask.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/mfa/setup" element={<MfaSetup />} />
        <Route path="/mfa/verify" element={<MfaVerify />} />
        <Route path="/search" element={<Search />} />
        <Route path="/ask" element={<Ask />} />
        <Route path="*" element={<Home />} />
      </Route>
    </Routes>
  );
}
