// Puente con las dos API oficiales de Boeing:
//   Boeing Part Search                → buscar piezas (no trae precios)
//   Boeing Part Price & Availability  → precio y existencia (pide cuenta de Boeing Distribution)
// Secretos (nunca llegan a la página): BOEING_API_KEY, BOEING_USUARIO, BOEING_CLAVE.
// Ajustes opcionales: BOEING_PRECIO = listPrice (precio de lista, normal) o netPrice (con tu descuento);
// BOEING_API_URL y BOEING_PRECIO_URL para cuando Boeing entregue las versiones nuevas.
const URL_BUSCAR = 'https://api.developer.boeingservices.com/boeing-part-search';
const URL_PRECIO = 'https://api.developer.boeingservices.com/boeing-part-price-availability';
const MAX = 20;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
class Falla extends Error { constructor(m, status = 502) { super(m); this.status = status; } }

const liga = (u) => (/^https:\/\//i.test(u || '') ? u : '');
const cod = (s) => String(s || '').trim().toUpperCase();
const sinProveedor = (s) => cod(s).replace(/=[^=]*$/, '');
const pieza = (p) => ({
  pn: p.partNumber || String(p.aviallPartNumber || '').replace(/=[^=]*$/, ''),
  pn_boeing: p.aviallPartNumber || '',
  n: p.name || p.description || '',
  d: p.description || '',
  b: p.manufacturer || '',
  url: liga(p.priceAvailabilityUrl) || liga(p.ecommerceUrl),
});

async function boeing(pedir, url, opciones) {
  try {
    return await pedir(url, { ...opciones, signal: AbortSignal.timeout(12000) });
  } catch {
    throw new Falla('Boeing no respondió. Intenta otra vez.');
  }
}
async function leer(r) {
  if (r.status === 401 || r.status === 403) throw new Falla('Boeing rechazó el acceso. Revisa que la llave y la cuenta sigan activas.');
  if (r.status === 429) throw new Falla('Se llegó al límite de consultas de Boeing. Espera un momento.');
  const j = r.ok ? await r.json().catch(() => null) : null;
  if (!j) throw new Falla('Boeing respondió con un error (' + r.status + ').');
  return j;
}

async function buscar(d, env, pedir) {
  const texto = String(d.texto || '').trim();
  if (texto.length < 2 || texto.length > 100) throw new Falla('Escribe de 2 a 100 caracteres.', 400);
  const u = new URL((env('BOEING_API_URL') || URL_BUSCAR).replace(/\/$/, '') + '/v1/query');
  u.searchParams.set('text', texto);
  u.searchParams.set('page', '0');
  u.searchParams.set('size', '10');
  const j = await leer(await boeing(pedir, u, { headers: { apikey: env('BOEING_API_KEY'), Accept: 'application/json' } }));
  if (!Array.isArray(j.products)) throw new Falla('Boeing mandó una respuesta que no se entiende.');
  return { piezas: j.products.map(pieza), total: (j.pagination && j.pagination.totalResults) || j.products.length };
}

let pase = ''; // se reutiliza mientras Boeing lo acepte
async function pedirPase(base, env, pedir) {
  const j = await leer(await boeing(pedir, base + '/token/v1/oauth', {
    headers: { apikey: env('BOEING_API_KEY'), 'x-username': env('BOEING_USUARIO'), 'x-password': env('BOEING_CLAVE'), Accept: 'application/json' },
  }));
  if (!j.access_token) throw new Falla('Boeing no aceptó el usuario o la contraseña.');
  return (pase = j.access_token);
}

// Un código con proveedor (REM38E=CH) debe coincidir completo: otro proveedor es otro precio.
function linea(lineas, codigo) {
  const c = cod(codigo);
  const L = lineas.filter((l) => cod(l.aviallPartNumber) === c || (!c.includes('=') && (cod(l.mfrPartNumber) === c || sinProveedor(l.aviallPartNumber) === c)));
  return L.length > 1 ? { error: 'Hay varias piezas con ese número; usa el código Boeing completo.' } : L[0] || { error: 'Boeing no encontró esa pieza.' };
}
async function precios(d, env, pedir) {
  if (!env('BOEING_USUARIO') || !env('BOEING_CLAVE')) throw new Falla('Falta configurar la cuenta de Boeing Distribution.', 503);
  const codigos = [...new Set((Array.isArray(d.codigos) ? d.codigos : []).map((c) => String(c || '').trim()).filter((c) => c && c.length <= 60))];
  if (!codigos.length || codigos.length > MAX) throw new Falla('Manda de 1 a ' + MAX + ' códigos.', 400);
  const base = (env('BOEING_PRECIO_URL') || URL_PRECIO).replace(/\/$/, '');
  const consulta = (t) => boeing(pedir, base + '/price-availability/v1/wtoken', {
    method: 'POST',
    headers: { apikey: env('BOEING_API_KEY'), 'x-boeing-parts-authorization': t, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ showNoStock: true, showLocation: false, productCodes: codigos }),
  });
  const guardado = pase;
  let r = await consulta(guardado || (await pedirPase(base, env, pedir)));
  if (guardado && (r.status === 401 || r.status === 403)) r = await consulta(await pedirPase(base, env, pedir)); // pase vencido
  const j = await leer(r);
  if (!Array.isArray(j.lineItems)) throw new Falla('Boeing mandó una respuesta que no se entiende.');
  if (cod(j.currency) !== 'USD') throw new Falla('Boeing mandó los precios en ' + (j.currency || 'una moneda sin indicar') + ', no en dólares. No se cambió nada.');
  const campo = env('BOEING_PRECIO') === 'netPrice' ? 'netPrice' : 'listPrice';
  return {
    precios: codigos.map((codigo) => {
      const l = linea(j.lineItems, codigo);
      if (l.error) return { codigo, error: l.error };
      const usd = Number(String(l[campo] ?? '').replace(/[$,\s]/g, ''));
      if (!(usd > 0)) return { codigo, error: (l.errors && l.errors[0] && l.errors[0].errorMessage) || 'Boeing no da precio para esta pieza.' };
      return { codigo, usd: Math.round(usd * 100) / 100, unidad: l.baseUOM || '', hay: l.inStock === true };
    }),
  };
}

export async function handler(req, env, pedir = fetch) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Usa POST' }, 405);
  const d = (await req.json().catch(() => null)) || {};
  const llave = !!env('BOEING_API_KEY');
  if (d.accion === 'estado') return json({ buscar: llave, precios: llave && !!env('BOEING_USUARIO') && !!env('BOEING_CLAVE') });
  if (!llave) return json({ error: 'Falta configurar la llave de Boeing.' }, 503);

  // Solo personal: mismo PIN y mismo bloqueo por intentos que el resto del taller
  const pub = req.headers.get('apikey') || env('SUPABASE_ANON_KEY'); // la misma llave pública que usa la página
  const acceso = await pedir(env('SUPABASE_URL') + '/rest/v1/rpc/gj_api', {
    method: 'POST',
    headers: { apikey: pub, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_pin: String(d.pin || ''), p_accion: 'login', p_datos: {} }),
  }).then((r) => r.json()).catch(() => null);
  if (!acceso || acceso.ok !== true) return json({ error: (acceso && acceso.error) || 'No se pudo revisar el PIN.' }, 401);

  try {
    if (d.accion === 'buscar') return json(await buscar(d, env, pedir));
    if (d.accion === 'precios') return json(await precios(d, env, pedir));
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    if (e instanceof Falla) return json({ error: e.message }, e.status);
    return json({ error: 'No se pudo consultar a Boeing.' }, 500);
  }
}
