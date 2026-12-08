import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { postJSON } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function MfaVerify() {
    const [code, setCode] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const { login } = useAuth();
    const navigate = useNavigate();

    async function handleSubmit(event) {
        event.preventDefault();
        setError('');
        setBusy(true);
        const result = await postJSON('/api/mfa/verify', { code });
        setBusy(false);

        if (result.ok) {
            login(result.data.username);
            navigate('/');
        } else if (result.status === 429) {
            setError('Too many wrong codes. Please wait a few minutes and try again.');
        } else if (result.status === 401 && result.data.error === 'Incorrect code') {
            setError('That code is not right. Check the code in your app and try again.');
        } else if (result.status === 401 || result.status === 400) {
            navigate('/login'); // the 5-minute window ran out
        } else if (result.status === 0) {
            setError('Could not reach the server. Please try again in a moment.');
        } else {
            setError('Something went wrong. Please try again.');
        }
    }

    return (
        <div className="auth-wrap">
            <section className="panel" aria-labelledby="mfa-verify-title">
                <h1 id="mfa-verify-title">Enter your code</h1>
                <p className="sub">Open your authenticator app and enter the 6-digit code for Daily Spark.</p>

                <form onSubmit={handleSubmit}>
                    <div className="field">
                        <label htmlFor="code">6-digit code</label>
                        <input id="code" name="code" type="text" inputMode="numeric"
                            autoComplete="one-time-code" required maxLength={6} pattern="[0-9]{6}" autoFocus
                            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                    </div>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    <button className="btn btn-block" type="submit" disabled={busy}>
                        {busy ? 'Checking…' : 'Verify and log in'}
                    </button>
                </form>
            </section>
        </div>
    );
}