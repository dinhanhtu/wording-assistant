export async function proxyOAuth(req, res, baseUrl, rawBody, setCors) {
  const target = baseUrl.replace(/\/+$/, '') + req.url;
  const headers = {};
  if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];
  if (req.headers.authorization) headers.Authorization = req.headers.authorization;
  let upstream;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : (rawBody || '')
    });
  } catch (err) {
    const body = JSON.stringify({
      error: 'OAuth helper unavailable at ' + baseUrl + ': ' + String((err && err.message) || err)
    });
    setCors(res);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(body);
    return;
  }
  const text = await upstream.text();
  setCors(res);
  res.writeHead(upstream.status, {
    'Content-Type': upstream.headers.get('content-type') || 'application/json'
  });
  res.end(text);
}
