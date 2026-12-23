# G&J Aviation

Catálogo de partes de aviación y taller (órdenes, inventario, ventas y compras, solicitudes) de G&J Aviation S.A. de C.V.

- `index.html`: la app completa (una sola página), publicada con GitHub Pages.
- `supabase/`: el SQL de la base de datos (tablas de inventario y pedidos, y datos de muestra).
- `originales/`: imágenes, logo oficial e intro en su tamaño original (la app ya trae las suyas por dentro).
- `icon-*.png`, `apple-touch-icon.png` y `manifest.webmanifest`: ícono de la app instalada; no moverlos.

La app usa la clave pública (publishable) de Supabase; todo el acceso a datos pasa por la función `gj_api`, que pide el PIN del taller.
