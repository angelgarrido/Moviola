# CLAUDE.md — Moviola

Juego de fiesta de adivinar películas. App SST pequeña: `web/` (Vite + TypeScript sin framework), `functions/` (API y autorizador) y `sst.config.ts`. Lee `README.md` para la arquitectura, el despliegue y lo pendiente.

## Principios

- La simplicidad manda: sin base de datos, sin framework, sin abstracciones que nadie ha pedido.
- El motor (`web/src/game.ts`) no toca el DOM ni la red: todo entra por `Deps`. Cualquier regla nueva lleva su prueba en `web/src/__tests__/game.test.ts`.
- La pantalla es la única fuente de verdad. Mandos y espectadores solo pintan la instantánea (`Snapshot`) y envían órdenes (`Command`); nunca deciden nada.
- La instantánea es pública dentro de la sala: no pongas en ella el título ni el año de la película antes de la fase `reveal`.
- Es un juego de grupo: hablar, gritar la respuesta y robar. El modo «en voz alta» es el modo por defecto y no se quita; escribir en el móvil es la alternativa, no al revés.
- Marca, tono de voz, colores, logo y personajes: `docs/brand/brand-book.md`. Los originales del logo están en `assets/brand/`.
- Textos de la interfaz, comentarios y commits en español.
- Nunca imprimas secretos (`SecretTmdbApiKey`, `SecretRoomTokenKey`, tokens de sala), ni el contenido de `.secrets*`.

## Comprobaciones antes de entregar

`npm test`, `npm run typecheck` y `npm run build`. Para ver cambios de interfaz, `npm run demo` y abrir `/?demo` en dos pestañas (pantalla y mando).

## Despliegue

Perfil `moviola-temp`, región `eu-west-3`, stages `dev` y `prod`. El despliegue lo lanza una persona: `npm run sso` y después `npm run deploy:dev` o `npm run deploy:prod`.
