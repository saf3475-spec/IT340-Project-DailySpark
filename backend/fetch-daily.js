// Fetches today's content from the external APIs and stores it in the database.
// Meant to run once a day. Safe to run again: rows that exist are kept.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { pickQuestionOfTheDay } = require('./questions');

const UA = 'DailySparkClassProject/1.0';
const TIMEOUT_MS = 10000;

const pool = new Pool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: 5432,
});

// Same log format as the API (timestamp, event, details)
fs.mkdirSync(path.join(__dirname, 'logs'), { recursive: true });
function log(event, details = {}) {
    const line = `${new Date().toISOString()} ${event} ${JSON.stringify(details)}\n`;
    process.stdout.write(line);
    fs.appendFileSync(path.join(__dirname, 'logs', 'app.log'), line);
}

// "Today" means today in New York, so content changes at New York midnight
function newYorkDate(override) {
    let year, month, day;
    if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) {
        [year, month, day] = override.split('-');       // e.g. node fetch-daily.js 2026-12-05
    } else {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
        }).formatToParts(new Date());
        const get = (t) => parts.find((p) => p.type === t).value;
        year = get('year'); month = get('month'); day = get('day');
    }
    const d = { year, month, day, iso: `${year}-${month}-${day}` };
    d.number = Math.floor(Date.UTC(+year, +month - 1, +day) / 86400000);
    return d;
}

async function fetchJson(url) {
    const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

const clip = (s, n) => (s == null ? null : String(s).slice(0, n));

async function getQuote(d) {
    let data = await fetchJson('https://zenquotes.io/api/today');
    let q = Array.isArray(data) ? data[0] : null;
    if (!q || !q.q) throw new Error('unexpected response');

    // Same as the quote we stored for an earlier day? Ask for a random one instead.
    const prev = await pool.query(
        `SELECT body FROM content WHERE type = 'quote' AND content_date < $1
     ORDER BY content_date DESC LIMIT 1`,
        [d.iso]
    );
    if (prev.rows[0] && prev.rows[0].body === q.q) {
        log('QUOTE_REPEAT', { date: d.iso });
        data = await fetchJson('https://zenquotes.io/api/random');
        q = Array.isArray(data) ? data[0] : null;
        if (!q || !q.q) throw new Error('unexpected response');
    }
    return { title: null, body: q.q, credit: clip(q.a, 200), image_url: null, source_name: 'ZenQuotes' };
}

async function getImage(d) {
    const data = await fetchJson(
        `https://api.wikimedia.org/feed/v1/wikipedia/en/featured/${d.year}/${d.month}/${d.day}`
    );
    const img = data && data.image;
    const url = img && ((img.thumbnail && img.thumbnail.source) || (img.image && img.image.source));
    if (!url) throw new Error('no image in response');
    const title = img.title ? String(img.title).replace(/^File:/, '').replace(/_/g, ' ') : null;
    const desc = img.description && img.description.text;
    return {
        title: clip(title, 200),
        body: desc || title || 'Featured picture',
        credit: clip((img.artist && img.artist.text) || (img.credit && img.credit.text), 200),
        image_url: url,
        source_name: 'Wikimedia Commons',
    };
}

async function getFact() {
    const data = await fetchJson('https://uselessfacts.jsph.pl/api/v2/facts/random');
    if (!data || !data.text) throw new Error('unexpected response');
    return { title: null, body: data.text, credit: null, image_url: null, source_name: 'Useless Facts' };
}

async function getWord(d) {
    const words = JSON.parse(fs.readFileSync(path.join(__dirname, 'words.json'), 'utf8'));
    for (let i = 0; i < 5; i += 1) {            // if a word has no definition, try the next one
        const word = words[(d.number + i) % words.length];
        try {
            const data = await fetchJson(
                'https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word)
            );
            const meaning = data[0].meanings[0];
            return {
                title: word,
                body: meaning.definitions[0].definition,
                credit: meaning.partOfSpeech || null,
                image_url: null,
                source_name: 'Free Dictionary API',
            };
        } catch (err) {
            log('FETCH_RETRY', { type: 'word', word, message: err.message });
        }
    }
    throw new Error('no usable word found');
}

async function getHistory(d) {
    const data = await fetchJson(
        `https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/all/${d.month}/${d.day}`
    );
    const list = (data.selected && data.selected.length ? data.selected : data.events) || [];
    if (!list.length) throw new Error('no events in response');
    const ev = list[d.number % list.length];
    return {
        title: ev.year != null ? String(ev.year) : null,
        body: ev.text,
        credit: null,
        image_url: null,
        source_name: 'Wikimedia',
    };
}

// Used only when ZenQuotes fails, so the card is never empty
function fallbackQuote(d) {
    const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'quotes.json'), 'utf8'));
    const q = list[d.number % list.length];
    log('QUOTE_FALLBACK', { date: d.iso });
    return { title: null, body: q.q, credit: q.a, image_url: null, source_name: 'Daily Spark fallback list' };
}

// Returns 1 if stored, 0 if that type already exists for the date
async function store(date, type, row) {
    const r = await pool.query(
        `INSERT INTO content (content_date, type, title, body, credit, image_url, source_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (content_date, type) DO NOTHING`,
        [date, type, row.title, row.body, row.credit, row.image_url, row.source_name]
    );
    return r.rowCount;
}

async function main() {
    const d = newYorkDate(process.argv[2]);
    log('FETCH_START', { date: d.iso });
    const jobs = [
        ['quote', async () => {
            try {
                return await getQuote(d);
            } catch (err) {
                log('FETCH_RETRY', { type: 'quote', message: err.message });
                return fallbackQuote(d);
            }
        }],
        ['image', () => getImage(d)],
        ['fact', () => getFact()],
        ['word', () => getWord(d)],
        ['history', () => getHistory(d)],
    ];
    let failures = 0;
    for (const [type, job] of jobs) {
        try {
            const row = await job();
            const stored = await store(d.iso, type, row);
            log(stored ? 'FETCH_OK' : 'FETCH_SKIPPED', { type, date: d.iso });
        } catch (err) {
            failures += 1;
            log('FETCH_FAIL', { type, message: err.message });
        }
    }
    try {
        const picked = await pickQuestionOfTheDay(pool, d.iso);
        log(picked ? 'FETCH_OK' : 'FETCH_SKIPPED', { type: 'question', date: d.iso });
    } catch (err) {
        failures += 1;
        log('FETCH_FAIL', { type: 'question', message: err.message });
    }
    log('FETCH_DONE', { date: d.iso, failures });
    await pool.end();
    process.exitCode = failures ? 1 : 0;   // a non-zero exit shows as a failed run in the journal
}

main();