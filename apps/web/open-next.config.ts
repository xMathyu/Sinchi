import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import staticAssetsIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';

// Las páginas que se prerenderizan (la landing, las legales, `/og.png`) se leen de
// los archivos de cada despliegue. No hace falta otra caché: nada aquí se revalida
// solo, y los paneles son `force-dynamic`, así que sus `revalidatePath` solo le
// avisan al navegador.
const cloudflare = defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});

export default {
  ...cloudflare,
  // Con webpack y no con Turbopack: OpenNext toma como raíz la carpeta del
  // `pnpm-lock.yaml`, que es esta, y Turbopack no sale de la raíz a buscar
  // `@sinchi/shared` y `@sinchi/ui`. Webpack sí sigue esos enlaces.
  buildCommand: 'pnpm build --webpack',
};
