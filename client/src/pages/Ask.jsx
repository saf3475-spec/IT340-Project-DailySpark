import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJSON, postJSON } from '../api.js';
import { useAuth } from '../auth.jsx';

export default function Ask() {
    const { user, loading } = useAuth();
    const [text, setText] = useState('');
    const [error, setError] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [mine, setMine] = useState([]);

    const loadMine = useCallback(async () => {
        const result = await getJSON('/api/questions/mine');
        if (result.ok) setMine(result.data.questions);
    }, []);

    useEffect(() => {
        if (user) loadMine();
    }, [user, loadMine]);

    async function handleSubmit(event) {
        event.preventDefault();
        setError('');
        setNote('');
        setBusy(true);
        const result = await postJSON('/api/questions', { text });
        setBusy(false);

        if (result.ok) {
            setNote('Thanks! Your question was received. Questions are used one per day, oldest first.');
            setText('');
            loadMine();
        } else if (result.status === 429) {
            setError('You have reached the limit of 5 questions per day. Try again tomorrow.');
        } else if (result.status === 400) {
            setError('Please write a question between 10 and 200 characters.');
        } else if (result.status === 401) {
            setError('Your session ended. Please log in again.');
        } else if (result.status === 0) {
            setError('Could not reach the server. Please try again in a moment.');
        } else {
            setError('Something went wrong. Please try again.');
        }
    }

    if (loading) return <div className="auth-wrap"><p className="hint">Loading…</p></div>;

    if (!user) {
        return (
            <div className="auth-wrap">
                <section className="panel">
                    <h1>Suggest a question</h1>
                    <p className="sub">Please <Link to="/login">log in</Link> to suggest a question for the community.</p>
                </section>
            </div>
        );
    }

    return (
        <div className="auth-wrap">
            <section className="panel" aria-labelledby="ask-title">
                <h1 id="ask-title">Suggest a question</h1>
                <p className="sub">One question becomes the Question of the day. Everyone can answer in the comments.</p>

                <form onSubmit={handleSubmit}>
                    <div className="field">
                        <label htmlFor="question">Your question</label>
                        <textarea id="question" required minLength={10} maxLength={200}
                            value={text} onChange={(e) => setText(e.target.value)} />
                        <p className="hint">{text.length} / 200 characters</p>
                    </div>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    {note && <p className="form-note" role="status">{note}</p>}
                    <button className="btn btn-block" type="submit" disabled={busy || text.trim().length < 10}>
                        {busy ? 'Sending…' : 'Submit question'}
                    </button>
                </form>

                {mine.length > 0 && (
                    <>
                        <h2 className="card-label" style={{ marginTop: 24 }}>Your questions</h2>
                        <ul className="comments">
                            {mine.map((q) => (
                                <li key={q.id}>
                                    <span className="meta">{q.used_on ? `Used on ${q.used_on}` : 'Waiting for its turn'}</span>
                                    {q.body}
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>
        </div>
    );
}