import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getJSON } from '../api.js';
import ContentCard, { CARD_LABELS } from '../components/ContentCard.jsx';

export default function Search() {
    const [params, setParams] = useSearchParams();
    // The form fields start from whatever is in the page address
    const [q, setQ] = useState(params.get('q') || '');
    const [type, setType] = useState(params.get('type') || '');
    const [sort, setSort] = useState(params.get('sort') || 'newest');
    const [from, setFrom] = useState(params.get('from') || '');
    const [to, setTo] = useState(params.get('to') || '');

    const [items, setItems] = useState([]);
    const [hasMore, setHasMore] = useState(false);
    const [status, setStatus] = useState('loading'); // loading | ready | invalid | error

    const queryString = params.toString();

    // Whenever the address (the chosen filters) changes, ask the server again
    useEffect(() => {
        let cancelled = false;
        setStatus('loading');
        getJSON(`/api/content/search?${queryString}`).then((result) => {
            if (cancelled) return;
            if (result.ok) {
                setItems(result.data.items);
                setHasMore(result.data.has_more);
                setStatus('ready');
            } else {
                setStatus(result.status === 400 ? 'invalid' : 'error');
            }
        });
        return () => { cancelled = true; };
    }, [queryString]);

    function handleSubmit(event) {
        event.preventDefault();
        const next = {};
        if (q.trim()) next.q = q.trim();
        if (type) next.type = type;
        if (sort !== 'newest') next.sort = sort;
        if (from) next.from = from;
        if (to) next.to = to;
        setParams(next);
    }

    function handleClear() {
        setQ(''); setType(''); setSort('newest'); setFrom(''); setTo('');
        setParams({});
    }

    async function loadMore() {
        const next = new URLSearchParams(queryString);
        next.set('offset', String(items.length));
        const result = await getJSON(`/api/content/search?${next}`);
        if (result.ok) {
            setItems((previous) => [...previous, ...result.data.items]);
            setHasMore(result.data.has_more);
        }
    }

    function bumpCount(id) {
        setItems((previous) =>
            previous.map((i) => (i.id === id ? { ...i, comment_count: i.comment_count + 1 } : i))
        );
    }

    return (
        <div className="page">
            <div className="page-head">
                <div>
                    <h1>Search</h1>
                    <p>Find past posts by text, type or date.</p>
                </div>
            </div>

            <form className="search-form" onSubmit={handleSubmit}>
                <div className="field">
                    <label htmlFor="q">Search text</label>
                    <input id="q" type="text" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <div className="field">
                    <label htmlFor="type">Type</label>
                    <select id="type" value={type} onChange={(e) => setType(e.target.value)}>
                        <option value="">All types</option>
                        {Object.entries(CARD_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                        ))}
                    </select>
                </div>
                <div className="field">
                    <label htmlFor="sort">Sort by</label>
                    <select id="sort" value={sort} onChange={(e) => setSort(e.target.value)}>
                        <option value="newest">Newest first</option>
                        <option value="oldest">Oldest first</option>
                        <option value="comments">Most comments</option>
                    </select>
                </div>
                <div className="field">
                    <label htmlFor="from">From date</label>
                    <input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <div className="field">
                    <label htmlFor="to">To date</label>
                    <input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </div>
                <div className="search-actions">
                    <button className="btn" type="submit">Search</button>
                    <button className="btn btn-ghost" type="button" onClick={handleClear}>Clear</button>
                </div>
            </form>

            {status === 'loading' && <p className="hint">Searching…</p>}
            {status === 'invalid' && (
                <p className="form-error" role="alert">Those search options are not valid. Please check the dates.</p>
            )}
            {status === 'error' && (
                <p className="form-error" role="alert">Could not run the search. Please try again.</p>
            )}
            {status === 'ready' && items.length === 0 && <p className="hint">No results. Try different words or filters.</p>}

            {status === 'ready' && items.length > 0 && (
                <>
                    <p className="hint">{items.length} result{items.length === 1 ? '' : 's'}{hasMore ? ' so far' : ''}</p>
                    <div className="results">
                        {items.map((item) => (
                            <ContentCard key={item.id} item={item} showDate onCommentAdded={bumpCount} />
                        ))}
                    </div>
                    {hasMore && (
                        <p style={{ textAlign: 'center' }}>
                            <button className="btn btn-ghost" type="button" onClick={loadMore}>Load more</button>
                        </p>
                    )}
                </>
            )}
        </div>
    );
}