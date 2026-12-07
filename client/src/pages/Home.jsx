import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJSON } from '../api.js';
import { useAuth } from '../auth.jsx';
import ContentCard, { CARD_LABELS } from '../components/ContentCard.jsx';

const ORDER = ['quote', 'image', 'fact', 'word', 'history', 'question'];

// Shown when a content type has nothing stored for the day (keeps the grid tidy)
function MissingCard({ type }) {
  return (
    <article className={`card card-${type} card-missing`}>
      <h2 className="card-label">{CARD_LABELS[type]}</h2>
      <p>
        {type === 'question'
          ? <>No question yet today. <Link to="/ask">Suggest one.</Link></>
          : 'Nothing here yet today. Check back soon.'}
      </p>
    </article>
  );
}

export default function Home() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error

  useEffect(() => {
    let cancelled = false;
    getJSON('/api/content/today').then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setItems(result.data.items);
        setStatus('ready');
      } else {
        setStatus('error');
      }
    });
    return () => { cancelled = true; };
  }, []);

  // A comment was posted: bump that card's count without reloading
  function bumpCount(id) {
    setItems((previous) =>
      previous.map((i) => (i.id === id ? { ...i, comment_count: i.comment_count + 1 } : i))
    );
  }

  const byType = Object.fromEntries(items.map((i) => [i.type, i]));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Today’s Spark</h1>
          <p>
            {user
              ? `Welcome back, ${user}.`
              : 'Fresh content every day. Log in to join the discussion.'}
          </p>
          {items.length > 0 && <p className="hint">Showing content for {items[0].content_date}</p>}
        </div>
        <div className="nav-actions">
          <Link className="btn" to="/ask">Suggest a question</Link>
          <Link className="btn btn-ghost" to="/search">Search and filter</Link>
        </div>
      </div>

      {status === 'loading' && <p className="hint">Loading today’s Spark…</p>}
      {status === 'error' && (
        <p className="form-error" role="alert">Could not load today’s content. Please refresh the page.</p>
      )}

      {status === 'ready' && (
        <div className="card-grid">
          {ORDER.map((type) =>
            byType[type]
              ? <ContentCard key={type} item={byType[type]} onCommentAdded={bumpCount} />
              : <MissingCard key={type} type={type} />
          )}
        </div>
      )}

      <p className="credits">
        Quotes provided by <a href="https://zenquotes.io/" target="_blank" rel="noopener noreferrer">ZenQuotes.io</a>.
        Images and history from Wikimedia, facts from Useless Facts, and definitions from the Free Dictionary API.
      </p>
    </div>
  );
}