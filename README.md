# ALTER Cleaning

[Ver demo](https://brunooulloa.github.io/alter-cleaning-demo/) · [Repositorio](https://github.com/brunooulloa/alter-cleaning-demo)

Demo de caja e inventario para una distribuidora de artículos de limpieza. Incluye resumen, catálogo, carrito, cobro simulado, comprobantes imprimibles, historial y ajustes de stock; usa una paleta monocromática con Liquid Glass **Prism**.

## Desarrollo local

Con Node.js 24:

```sh
npm ci
npm run dev
```

Abrí `http://127.0.0.1:5173`. Controles disponibles:

```sh
npm run lint
npm test
npm run build
```

GitHub Actions ejecuta estos controles y publica el build en Pages. La variable de proceso `VITE_BASE_PATH=/alter-cleaning-demo/` configura el prefijo de publicación; sin ella se usa `/`. Debe ser una ruta absoluta de URL con barras inicial y final; no se necesita un archivo de entorno.

## Datos de ejemplo

Los productos y las ventas son de demostración. Los cambios se guardan únicamente en ese navegador, sin sincronización entre dispositivos ni cobros reales; los comprobantes no tienen validez fiscal. **Restablecer demo** recupera los ejemplos y reemplaza solo los datos de esta aplicación.

Es una demo de una pestaña, sin servidor ni cuentas; no está preparada para operar un negocio en producción. Las pruebas de dominio verifican transacciones y persistencia; la revisión visual es independiente.

## Referencias

La estructura de tarjetas, gráfico y tablas toma como referencia [Admin Dashboard Cards de wrapcoders / 21st.dev](https://21st.dev/@wrapcoders/components/admin-dashboard-cards). Implementada con React, TypeScript, Vite, Lucide y CSS propio; el logo original se conserva sin modificar y se presenta en gris.

La biblioteca Agentic Liquid Glass se distribuye sin modificaciones en `public/glass`. Aplica el preset Prism original de forma homogénea a los paneles, tarjetas y diálogos de toda la app, sobre un canvas estático y con fallback CSS. La iluminación de los paneles permanece fija al desplazar la página; una política compartida controla entradas, interacción y cierre de diálogos, y respeta movimiento reducido. DM Sans y Manrope se cargan desde Google Fonts; si no están disponibles se usa la tipografía sans-serif del sistema.

Para pruebas optativas, [`?glass=sync`](https://brunooulloa.github.io/alter-cleaning-demo/?glass=sync) observa cambios de geometría durante la actividad y [`?glass=direct`](https://brunooulloa.github.io/alter-cleaning-demo/?glass=direct) prueba la presentación directa de WebGL; el modo predeterminado conserva el renderizador nativo. La alternativa directa limita sus contextos y vuelve al modo nativo para toda la app si no puede cubrir las superficies visibles. El [diagnóstico de publicación](https://brunooulloa.github.io/alter-cleaning-demo/diagnostics/glass-publication.html) permite comparar copia 2D y WebGL directo con un mismo contexto; la aceptación de su presentación en Safari real sigue pendiente.
