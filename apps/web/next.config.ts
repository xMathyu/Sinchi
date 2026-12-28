import { join } from 'node:path';
import type { NextConfig } from 'next';

/**
 * La raíz del monorepo: de ahí salen `packages/shared` y `packages/ui`. Va dicha
 * porque Next la deduce por el archivo de pnpm o npm más cercano, y desde que
 * existe `apps/web/pnpm-workspace.yaml` se quedaría en esta carpeta. OpenNext fija
 * la suya por esa variable, y si no coinciden no encuentra lo que Next compiló.
 */
const RAIZ = process.env.NEXT_PRIVATE_OUTPUT_TRACE_ROOT ?? join(import.meta.dirname, '..', '..');

/**
 * La landing nacio estatica (`output: 'export'`) y dejo de serlo al entrar el
 * panel del dueno. Conviene decir por que, porque el comentario anterior pedia
 * explicitamente que nadie arrastrara un servidor sin querer.
 *
 * El panel necesita sesion, y la sesion se guarda en una cookie `httpOnly`: el
 * JWT de Sinchi abre la caja del gimnasio entero, asi que no puede quedar al
 * alcance de `document.cookie`. Una cookie `httpOnly` no la puede leer el
 * navegador — y tampoco la puede MANDAR a Cloud Run, que esta en otro dominio.
 * De ahi sale toda la forma del panel: quien habla con la api es el servidor de
 * Next, leyendo la cookie; los Server Components pintan ya con los datos y las
 * mutaciones van por Server Actions. En el navegador no hay cliente de api, ni
 * token, ni CORS que abrir.
 *
 * Lo que NO se pierde: la landing sigue siendo estatica. Sus paginas no leen
 * cookies ni cabeceras, asi que el App Router las prerenderiza en el build y
 * Cloudflare las sirve ya hechas, sin correr React. Lo que cambia es que ahora,
 * ademas, hay rutas que corren en el servidor — y eso es deliberado, no un
 * descuido: esta escrito en `docs/decisiones.md` §18.
 */
const nextConfig: NextConfig = {
  images: { unoptimized: true },
  typedRoutes: true,
  // Vercel la ponía sola: que el navegador no vuelva a entrar por http a un sitio
  // que guarda la sesión del dueño.
  headers: async () => [
    {
      source: '/:path*',
      headers: [{ key: 'Strict-Transport-Security', value: 'max-age=63072000' }],
    },
    // La dirección de prueba no sale en los buscadores: competiría con sinchi.fit.
    {
      source: '/:path*',
      has: [{ type: 'host', value: '.*\\.workers\\.dev' }],
      headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
    },
  ],
  turbopack: { root: RAIZ },
  // Next 16 escribe un AGENTS.md y un CLAUDE.md propios en cada arranque. Las
  // convenciones de este repo estan en el CLAUDE.md de la raiz, y un archivo
  // generado que las contradice a mitad de arbol es peor que no tener ninguno.
  agentRules: false,
};

export default nextConfig;
