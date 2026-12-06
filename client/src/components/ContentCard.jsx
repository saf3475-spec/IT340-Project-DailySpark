import { useState } from 'react';
import CommentThread from './CommentThread.jsx';

export const CARD_LABELS = {
    quote: 'Quote of the day',
    image: 'Image of the day',
    fact: 'Fun fact',
    word: 'Word of the day',
    history: 'On this day in history',
    question: 'Question of the day',
};

// One content card (any type) with its own expandable comment thread.
export default function ContentCard({ item, showDate = false, onCommentAdded }) {
    const [open, setOpen] = useState(false);
    const count = item.comment_count;

    const heading = (
        <h2 className="card-label">
            {CARD_LABELS[item.type] || item.type}
            {showDate && <span className="card-date"> · {item.content_date}</span>}
        </h2>
    );
    const foot = (
        <div className="card-foot">
            <span>{count} {count === 1 ? 'comment' : 'comments'}</span>
            <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? 'Hide comments' : 'Comments'}
            </button>
        </div>
    );
    const thread = open ? (
        <CommentThread contentId={item.id} onAdded={() => onCommentAdded && onCommentAdded(item.id)} />
    ) : null;

    if (item.type === 'quote') {
        return (
            <article className="card card-quote">
                {heading}
                <blockquote>“{item.body}”</blockquote>
                {item.credit && <cite>{item.credit}</cite>}
                {foot}
                {thread}
            </article>
        );
    }

    if (item.type === 'image') {
        return (
            <article className="card card-image">
                {item.image_url && <img src={item.image_url} alt={item.title || 'Featured picture'} loading="lazy" />}
                <div className="card-body">
                    {heading}
                    {item.title && <p><strong>{item.title}</strong></p>}
                    <p>{item.body}</p>
                    {item.credit && <p className="credit">Credit: {item.credit}</p>}
                    {foot}
                    {thread}
                </div>
            </article>
        );
    }

    if (item.type === 'word') {
        return (
            <article className="card card-word">
                {heading}
                <div className="word">{item.title}{item.credit && <small>{item.credit}</small>}</div>
                <p>{item.body}</p>
                {foot}
                {thread}
            </article>
        );
    }

    if (item.type === 'history') {
        return (
            <article className="card card-history">
                {heading}
                <p>{item.title && <strong>{item.title}: </strong>}{item.body}</p>
                {foot}
                {thread}
            </article>
        );
    }

    if (item.type === 'question') {
        return (
            <article className="card card-question">
                {heading}
                <div className="question-text">{item.body}</div>
                {item.credit && <span className="suggested-by">Suggested by @{item.credit}</span>}
                {foot}
                {thread}
            </article>
        );
    }

    // fact (and any other type)
    return (
        <article className={`card card-${item.type}`}>
            {heading}
            <p>{item.body}</p>
            {foot}
            {thread}
        </article>
    );
}