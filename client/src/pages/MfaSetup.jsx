import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { postJSON } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function MfaSetup() {
    const [qr, setQr] = useState('');
    const [secret, setSecret] = useState('');
    const [code, setCode] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const { login } = useAuth();
    const navigate = useNavigate();

    // When the page opens, ask the server for a fresh secret and QR code
    useEffect(() => {
        let cancelled = false;
        postJSON('/api/mfa/setup', {}).then((result) => {
            if (cancelled) return;
            if (result.ok) {
                setQr(result.data.qr);
                setSecret(result.data.secret);
            } else if (result.status === 401) {
                navigate('/login'); // no pending login (or it timed out)
            } else if (result.status === 0) {
                setError('Could not reach the server. Please try again in a moment.');
            } else {
                setError('Something went wrong. Please refresh the page.');
            }
        });
        return () => { cancelled = true; };
    }, [navigate]);

    async function handleSubmit(event) {
        event.preventDefault();
        setError('');
        setBusy(true);
        const result = await postJSON('/api/mfa/confirm', { code });
        setBusy(false);

        if (result.ok) {
            login(result.data.username);
            navigate('/');
        } else if (result.status === 429) {
            setError('Too many wrong codes. Please wait a few minutes and try again.');
        } else if (result.status === 401 && result.data.error === 'Incorrect code') {
            setError('That code is not right. Check the code in your app and try again.');
        } else if (result.status === 401) {
            navigate('/login'); // the 5-minute window ran out
        } else if (result.status === 0) {
            setError('Could not reach the server. Please try again in a moment.');
        } else {
            setError('Something went wrong. Please refresh the page and scan the new code.');
        }
    }

    return (
        <div className="auth-wrap">
            <section className="panel" aria-labelledby="mfa-setup-title">
                <h1 id="mfa-setup-title">Turn on two-step login</h1>
                <p className="sub">
                    Scan this QR code with an authenticator app (for example Google Authenticator),
                    then enter the 6-digit code it shows.
                </p>

                {qr ? (
                    <>
                        <img src={qr} alt="QR code for your authenticator app" width="220" height="220" />
                        <p className="hint">
                            Can't scan? Enter this key in your app instead: <code>{secret}</code>
                        </p>
                    </>
                ) : (
                    !error && <p className="hint">Preparing your QR code…</p>
                )}

                <form onSubmit={handleSubmit}>
                    <div className="field">
                        <label htmlFor="code">6-digit code</label>
                        <input id="code" name="code" type="text" inputMode="numeric"
                            autoComplete="one-time-code" required maxLength={6} pattern="[0-9]{6}"
                            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                    </div>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    <button className="btn btn-block" type="submit" disabled={busy || !qr}>
                        {busy ? 'Checking…' : 'Turn on and continue'}
                    </button>
                </form>
            </section>
        </div>
    );
}