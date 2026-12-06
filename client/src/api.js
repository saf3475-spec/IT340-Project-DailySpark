// Talks to the back end through Nginx (relative path, same origin).
// Returns { ok, status, data }. status 0 means the server could not be reached.
// credentials: 'same-origin' makes the browser send the login cookie with every request.
async function request(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    return { ok: false, status: 0, data: {} };
  }
  let data = {};
  try {
    data = await res.json();
  } catch (err) {
    /* response had no JSON body */
  }
  return { ok: res.ok, status: res.status, data };
}

export function postJSON(path, body) {
  return request('POST', path, body);
}

export function getJSON(path) {
  return request('GET', path);
}