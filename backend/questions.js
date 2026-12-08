// Shared by the API and the daily fetch script.

// Today's date in New York as YYYY-MM-DD
function newYorkIso() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
}

// Makes the oldest unused question the "Question of the day" for dateIso.
// Does nothing if that day already has a question, or no question is waiting.
// Returns the question, or null if nothing changed.
async function pickQuestionOfTheDay(pool, dateIso) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const have = await client.query(
            "SELECT 1 FROM content WHERE content_date = $1 AND type = 'question'", [dateIso]
        );
        if (have.rowCount > 0) {
            await client.query('COMMIT');
            return null;
        }
        const waiting = await client.query(
            `SELECT q.id, q.body, u.username
       FROM questions q JOIN users u ON u.id = q.user_id
       WHERE q.used_on IS NULL
       ORDER BY q.created_at ASC, q.id ASC LIMIT 1`
        );
        const q = waiting.rows[0];
        if (!q) {
            await client.query('COMMIT');
            return null;
        }
        const ins = await client.query(
            `INSERT INTO content (content_date, type, title, body, credit, image_url, source_name)
       VALUES ($1, 'question', NULL, $2, $3, NULL, 'Community')
       ON CONFLICT (content_date, type) DO NOTHING`,
            [dateIso, q.body, q.username]
        );
        if (ins.rowCount === 1) {
            await client.query('UPDATE questions SET used_on = $1 WHERE id = $2', [dateIso, q.id]);
        }
        await client.query('COMMIT');
        return ins.rowCount === 1 ? q : null;
    } catch (err) {
        await client.query('ROLLBACK').catch(() => { });
        throw err;
    } finally {
        client.release();
    }
}

module.exports = { newYorkIso, pickQuestionOfTheDay };