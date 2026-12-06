import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJSON, postJSON } from '../api.js';
import { useAuth } from '../auth.jsx';

// The comments under one card: list them, and let logged-in users add one.
export default function CommentThread({ contentId, onAdded }) {
    const { user } = useAuth();
    const [comments, setComments] = useState([]);
    const [status, setStatus] = useState('loading'); // loading | ready | error
    const [text, setText] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let cancelled = false;
        getJSON(`/api/content/${contentId}/comments`).then((result) => {
            if (cancelled) return;
            if (result.ok) {
                setComments(result.data.comments);
                setStatus('ready');
            } else {
                setStatus('error');
            }
        });
        return () => { cancelled = true; };
    }, [contentId]);

    async function handleSubmit(event) {
        event.preventDefault();
        setError('');
        setBusy(true);
        const result = await postJSON(`/api/content/${contentId}/comments`, { text });
        setBusy(false);

        if (result.ok) {
            setComments((previous) => [...previous, result.data]);
            setText('');
            onAdded();
        } else if (result.status === 401) {
            setError('Your session ended. Please log in again.');
        } else if (result.status === 0) {
            setError('Could not reach the server. Please try again in a moment.');
        } else {
            setError('Could not post your comment. Please try again.');
        }
    }

    return (
        <div className="thread">
            {status === 'loading' && <p className="hint">Loading comments…</p>}
            {status === 'error' && <p className="form-error" role="alert">Could not load comments.</p>}
            {status === 'ready' && comments.length === 0 && (
                <p className="hint">No comments yet. Be the first.</p>
            )}
            {comments.length > 0 && (
                <ul className="comments">
                    {comments.map((c) => (
                        <li key={c.id}>
                            <span className="meta">
                                <strong>{c.username}</strong> ·{' '}
                                {new Date(c.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                            </span>
                            {c.body}
                        </li>
                    ))}
                </ul>
            )}

            {user ? (
                <form className="comment-form" onSubmit={handleSubmit}>
                    <div className="field">
                        <label htmlFor={`comment-${contentId}`}>Add a comment</label>
                        <textarea id={`comment-${contentId}`} required maxLength={1000}
                            value={text} onChange={(e) => setText(e.target.value)} />
                    </div>
                    {error && <p className="form-error" role="alert">{error}</p>}
                    <button className="btn" type="submit" disabled={busy || !text.trim()}>
                        {busy ? 'Posting…' : 'Post comment'}
                    </button>
                </form>
            ) : (
                <p className="hint"><Link to="/login">Log in</Link> to join the discussion.</p>
            )}
        </div>
    );
}