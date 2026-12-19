# G&J Aviation

Catálogo de partes de aviación y taller (órdenes, inventario, ventas y compras, solicitudes) de G&J Aviation S.A. de C.V.

- `index.html`: la app completa (una sola página), publicada con GitHub Pages.
- `supabase/`: el SQL de la base de datos (tablas de inventario y pedidos, y datos de muestra).
- Imágenes e intro con el logo oficial.

La app usa la clave pública (publishable) de Supabase; todo el acceso a datos pasa por la función `gj_api`, que pide el PIN del taller.
