# Moviola

Juego de fiesta por equipos para adivinar películas a partir de un fotograma.

Cada equipo empieza con una película en su línea de tiempo. En su turno ve un fotograma y tiene dos intentos para decir de qué película es; si se atasca, puede abrir el plano o ver la moviola a cambio de menos puntos. Después coloca la película en su línea de tiempo, antes o después de las que ya tiene según el año de estreno: si acierta el hueco, suma puntos y se la queda. Si falla, el siguiente equipo puede rebotar, y en cualquier momento otro equipo puede intentar un robo. Gana quien más puntos tenga al acabar las rondas.

La tele (o cualquier pantalla) ejecuta la partida y los móviles se unen con un QR como mandos de equipo o espectadores.

## Cómo está montado

| Parte | Dónde | Qué hace |
| --- | --- | --- |
| Web | `web/` (Vite + TypeScript, sin framework) | Pantalla, mando y espectador. El motor del juego (`src/game.ts`) solo corre en la pantalla |
| API | `functions/src/api.ts` (Lambda con Function URL) | Crear sala, unirse y proxy de TMDB con la clave en el servidor |
| Tiempo real | `sst.aws.Realtime` (IoT Core, MQTT por WebSocket) | La pantalla publica el estado; los mandos publican órdenes |
| Autorizador | `functions/src/authorizer.ts` | Valida el token de sala y concede los temas según el papel |

No hay base de datos: el backend firma tokens de sala (`sala + papel + caducidad`) y la partida vive en el navegador de la pantalla.

Temas por sala, bajo `moviola/{stage}`:

- `{sala}/state`: lo publica solo la pantalla, lo leen todos.
- `{sala}/cmd`: lo publican los mandos, lo lee solo la pantalla.

## Desplegar

Cuenta AWS `760455536399`, perfil `moviola-temp`, región `eu-west-3`. Dominio: `moviola.agp.cat` en `prod` y `{stage}.moviola.agp.cat` en el resto.

```bash
npm install
npm run sso                 # inicio de sesión SSO (sesión `neurobrew`)
cp .secrets.template .secrets.dev   # y rellena los dos valores
npm run deploy:dev          # carga .secrets.dev y despliega el stage dev
```

| Script | Qué hace |
| --- | --- |
| `npm run sso` | Inicia sesión en AWS por SSO |
| `npm run dev` | `sst dev` en tu stage personal |
| `npm run deploy` | Carga `.secrets` y despliega tu stage personal |
| `npm run deploy:dev` / `deploy:prod` | Carga `.secrets.dev` / `.secrets.prod` y despliega ese stage |
| `npm run secrets:load` / `:load-dev` / `:load-prod` | Solo carga los secretos |
| `npm run remove -- --stage <stage>` | Borra un stage |

Secretos (ver `.secrets.template`): `SecretTmdbToken` (token de acceso de lectura de TMDB, que el proxy envía como `Authorization: Bearer`) y `SecretRoomTokenKey`. `SecretTmdbApiKey` (la clave corta v3) puede guardarse como respaldo, pero la app no la usa. SST exige que el nombre empiece por mayúscula, así que siguen la forma `SecretXxx` de `today`.

CloudFront, su certificado (us-east-1) y el registro DNS de Route 53 quedan fuera de `eu-west-3`; `npx sst remove --stage <stage>` lo borra todo igualmente.

## Probar en local sin AWS

```bash
npm run demo   # http://localhost:5173/?demo
```

El modo demostración usa películas inventadas y un canal entre pestañas del mismo navegador: crea la partida en una pestaña y abre el enlace de unirse en otra.

```bash
npm test          # motor del juego, tokens y permisos
npm run typecheck
```

## Marca

Logo, colores, tipografía, personajes y tono de voz: [`docs/brand/brand-book.md`](docs/brand/brand-book.md). Originales en `assets/brand/`.

## Reglas

- La sala de espera va en dos pasos: primero los ajustes de la partida y después los equipos, con el QR para unirse.
- Desde el móvil se elige equipo o mirar, y se puede añadir un equipo más. Cada mando puede cambiar el nombre de su equipo antes de empezar, y cambiar de equipo cuando quiera con «Cambiar de equipo».
- La respuesta se dice en voz alta por defecto; escribir el título es la alternativa. En voz alta, el equipo que lo sabe pulsa «¡Lo sé!» y lo dice; después un rival pulsa «Destapar», el título sale en la pantalla y ese rival decide si acertó. Nadie juzga su propia respuesta. Si ningún rival tiene mando, los botones salen en la pantalla.
- Tiempo para responder (en la sala de espera: 20, 30 o 45 segundos, o sin límite; 30 por defecto): si el equipo no responde a tiempo, cuenta como «No lo sé» y pasa el rebote. El equipo del rebote y el que roba tienen la mitad; si se les acaba, el rebote es «Paso» y el robo cuenta como fallido. «¡Lo sé!» para el reloj, y la moviola lo detiene mientras se ve. El póster oculto tiene sus propios 15 segundos. Colocar en la línea de tiempo también tiene ese tiempo (la mitad en un rebote de línea); si se acaba, cuenta como «No lo sé» al colocar.
- «No lo sé» nunca resta. Fallar sí: −1 al fallar la película (escribiendo, solo si fallan los dos intentos), −1 al colocar en un hueco equivocado y −3 en un robo fallido.
- Dos intentos para decir la película: 3 puntos a la primera vista, 2 con el plano abierto, 1 tras la moviola. Otra película de la misma saga asegura 1 punto.
- Pruebas: además del fotograma, el turno puede ser de póster oculto, reparto, personajes o sinopsis. En la sala de espera se elige cuáles entran y en cada turno sale una al azar, con más peso para unas que para otras: fotograma 4, póster oculto 3, sinopsis 2, reparto 1 y personajes 1 (con todas elegidas, más o menos un 36 %, un 27 %, un 18 % y un 9 % cada una de las dos últimas). Valen lo mismo: 3 puntos sin ayuda, 2 con «Más pista» y 1 con «Última pista». Si la película no tiene material para una prueba, sale otra o el fotograma.
  - Póster oculto, contra reloj: el cartel sin texto se va descubriendo solo durante 15 segundos (desenfoque, píxeles, casillas que se levantan o un foco que se mueve; cambia cada turno). El descubrimiento va al ritmo del reloj: se nota desde el primer segundo y el cartel queda entero un poco antes de que se acabe el tiempo. Vale 3 los primeros 5 segundos, después 2 y después 1; no tiene «Más pista» ni «Última pista». «¡Lo sé! ¡Para!» (o «¡Para!» si se escribe) y el robo paran el reloj y fijan lo que vale. Después de pararlo, ya no se puede robar. Si se acaba el tiempo, cuenta como «No lo sé». El reloj espera a que se abra el telón.
  - Reparto: primero tres secundarios, después dos más y al final el protagonista. Si solo ponen la voz (películas de animación o papeles de voz), la foto lleva la marca «Voz».
  - Personajes: primero dos personajes secundarios; después la década («Años 80») y quién la dirige, y al final el personaje protagonista. Se saltan los vacíos y los que hacen de sí mismos.
  - Sinopsis: la primera frase; después entera, y al final los géneros y el protagonista. El título se tapa en los textos.
- En cuanto se acaba la adivinanza (se acierte o no), la pantalla muestra el título para que todos sepan qué película era; el año sigue oculto hasta el final, porque es lo que se coloca.
- Línea de tiempo: +2 si la colocas en el hueco correcto por año, y te la quedas; −1 si el hueco es otro; «No lo sé» no suma ni resta. En el móvil se toca un hueco para elegirlo, la pantalla lo enseña a todos para que se pueda discutir y «Colocar aquí» lo confirma.
- Rebote de película: si el equipo dice «No lo sé» o falla escribiendo, el siguiente tiene un intento por 2 puntos; fallarlo resta 1. Con el título ya destapado no hay rebote.
- Rebote de línea: si la coloca mal o dice «No lo sé», el siguiente puede colocarla en la suya (+2 y se la queda; fallar no resta).
- Un rebote, de película o de línea, va a un solo equipo y una sola vez. Con dos equipos pasa solo al otro. Con tres o más hay que pedirlo: sale el botón «¡Rebote!» y se lo lleva el primero que lo pulse; si nadie lo pulsa en 10 segundos, no hay rebote.
- Robo: mientras otro equipo adivina, cualquiera puede pulsar ¡Robo! (2 por equipo y partida). Si acierta se lleva los puntos de la película y la coloca en su línea; cada fallo, de película o de línea, le resta 3. Durante un robo siguen valiendo los rebotes.
- Películas: cada categoría saca las suyas de las más votadas en TMDB, a elegir entre «Muy conocidas» (unas 300), «Conocidas» (unas 1.000, por defecto) y «Para cinéfilos» (unas 3.000). Con «Sin cortos», activado por defecto, se dejan fuera las películas de menos de 30 minutos.
- Sin repeticiones: la pantalla recuerda las películas ya jugadas y no las repite mientras queden otras en las categorías elegidas. «Olvidar películas jugadas», en la sala de espera, empieza de cero. Las listas de películas de TMDB también se guardan en la pantalla durante 30 días, así que repetir categorías apenas hace peticiones.

## Si la tele enseña una versión antigua

Tras un despliegue, la portada tiene el botón «Recargar la última versión»: vacía lo que el navegador tenga guardado y vuelve a pedir la página y sus archivos. El botón sale en todos los stages menos en `prod`. Al lado sale la fecha de la versión cargada, para comparar dos dispositivos de un vistazo.

## Pendiente

El orden de trabajo y los motivos están en [`docs/next-steps.md`](docs/next-steps.md). Lo que falta, en corto:

- Ya está desplegado en `dev` y se ha jugado una partida con móviles, pero con la versión anterior del modo en voz alta. Falta jugar la versión actual.
- Las pruebas de póster, reparto, personajes y sinopsis solo se han probado con las películas inventadas del modo demostración. Falta ver con TMDB real cuántas películas tienen póster sin texto y nombres de personaje en español.
- Si la pantalla se recarga, la partida sigue (misma sala, marcador y turno), pero si se cierra la pestaña o el navegador se pierde.
- `POST /rooms` es público: conviene limitar peticiones antes de difundir la dirección.
- `index.html` de la raíz es la versión anterior de un solo archivo, que sigue publicada en GitHub Pages hasta que el dominio nuevo funcione.

Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.
