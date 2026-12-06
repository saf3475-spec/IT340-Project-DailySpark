import { createContext, useContext, useEffect, useState } from 'react';
import { getJSON, postJSON } from './api.js';

// The real login lives in an httpOnly cookie that JavaScript cannot read.
// This context only holds the username for the page UI. We learn it by asking
// the server ("/api/me"), so it is always what the server believes.
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);       // username, or null when logged out
  const [loading, setLoading] = useState(true); // true until the server has answered

  // On first load (including page reloads), ask the server if we are logged in
  useEffect(() => {
    let cancelled = false;
    getJSON('/api/me').then((result) => {
      if (cancelled) return;
      setUser(result.ok ? result.data.username : null);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  // The server already set the cookie during /api/login; this just updates the UI
  function login(name) {
    setUser(name);
  }

  // Ask the server to clear the cookie, then update the UI
  async function logout() {
    await postJSON('/api/logout', {});
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}