// Busca piezas en la API oficial de Boeing (Boeing Part Search, GET /v1/query).
// La llave vive solo aquí, en el secreto BOEING_API_KEY; nunca llega a la página.
// Esta API no trae precios: da la pieza y la liga donde Boeing muestra precio y existencia.
// Boeing avisa que la cambiará por otra versión: la dirección se cambia con BOEING_API_URL
// y, si cambian los nombres de los campos, solo hay que ajustar `pieza`.
const URL_BASE = 'https://api.developer.boeingservices.com/boeing-part-search';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const liga = (u) => (/^https:\/\//i.test(u || '') ? u : '');
const pieza = (p) => ({
  pn: p.partNumber || String(p.aviallPartNumber || '').replace(/=[^=]*$/, ''),
  pn_boeing: p.aviallPartNumber || '',
  n: p.name || p.description || '',
  d: p.description || '',
  b: p.manufacturer || '',
  url: liga(p.priceAvailabilityUrl) || liga(p.ecommerceUrl),
});

export async function handler(req, env, pedir = fetch) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Usa POST' }, 405);
  const d = (await req.json().catch(() => null)) || {};
  const llave = env('BOEING_API_KEY');
  if (d.estado) return json({ listo: !!llave });
  if (!llave) return json({ error: 'Falta configurar la llave de Boeing.' }, 503);

  const texto = String(d.texto || '').trim();
  const pagina = Number.isInteger(d.pagina) && d.pagina >= 0 ? d.pagina : 0;
  if (texto.length < 2 || texto.length > 100) return json({ error: 'Escribe de 2 a 100 caracteres.' }, 400);

  // Solo personal: mismo PIN y mismo bloqueo por intentos que el resto del taller
  const pub = env('SUPABASE_ANON_KEY');
  const acceso = await pedir(env('SUPABASE_URL') + '/rest/v1/rpc/gj_api', {
    method: 'POST',
    headers: { apikey: pub, Authorization: 'Bearer ' + pub, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_pin: String(d.pin || ''), p_accion: 'login', p_datos: {} }),
  }).then((r) => r.json()).catch(() => null);
  if (!acceso || acceso.ok !== true) return json({ error: (acceso && acceso.error) || 'No se pudo revisar el PIN.' }, 401);

  const u = new URL((env('BOEING_API_URL') || URL_BASE).replace(/\/$/, '') + '/v1/query');
  u.searchParams.set('text', texto);
  u.searchParams.set('page', String(pagina));
  u.searchParams.set('size', '10');
  let r;
  try {
    r = await pedir(u, { headers: { apikey: llave, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  } catch {
    return json({ error: 'Boeing no respondió. Intenta otra vez.' }, 502);
  }
  if (r.status === 401 || r.status === 403) return json({ error: 'Boeing rechazó la llave. Revisa que siga activa.' }, 502);
  if (r.status === 429) return json({ error: 'Se llegó al límite de búsquedas de Boeing. Espera un momento.' }, 502);
  const j = r.ok ? await r.json().catch(() => null) : null;
  if (!j || !Array.isArray(j.products)) return json({ error: 'Boeing respondió con un error (' + r.status + ').' }, 502);
  return json({ piezas: j.products.map(pieza), total: (j.pagination && j.pagination.totalResults) || j.products.length });
}
