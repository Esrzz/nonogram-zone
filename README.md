# Nonogram Zone

Nonogramas diarios, semanales y mensuales para la comunidad de Gaming Zone.
Misma estética que [Gaming Zone](https://github.com/Esrzz/gaming-zone) y Monopolio del Janeo (aurora violeta + estela del mouse).

## Estado
- Login simple: el nombre se cruza con los perfiles de Discord del Worker de Gaming Zone (`/api/members`); si no responde se usa `src/data/avatars.json`.
- Menú al elegir perfil: **Crear nonogramas**, **Resolver nonogramas** (aleatorio de 5×5 a 30×30, siempre de solución única y resoluble por lógica; también los guardados), **Mensual 35×35** (uno por mes, igual para todos) y **Ranking** 🏆 (ver más abajo). Los tableros grandes se recorren con zoom. La **Carrera mundial 150×150** se eliminó; las entradas viejas siguen apareciendo en el historial.
- Antes de resolver hay una **cuenta regresiva** (3, 2, 1): el tablero queda tapado y el cronómetro arranca en el "¡YA!".
- Perfil: **Mi historial** (botón en el menú) con los nonogramas resueltos (sin usar "Mostrar solución"), tiempo y mejor tiempo por tamaño (solo de solitario: las partidas cooperativas figuran en la lista pero no entran en el mejor tiempo); se guarda en el navegador por perfil (`nz-history:<perfil>`).
- Pistas: tocá un número para tacharlo; en Ajustes › Jugabilidad, "Tachado automático" tacha una fila/columna cuando lo pintado coincide con sus pistas (aunque no sea la solución).
- Trazo bloqueado (Ajustes › Jugabilidad › "Bloquear trazo", activado por defecto): al resolver, lo que pintás queda en la fila o columna de la primera celda, sin diagonales. Al crear el trazo es libre.
- "Autocompletar cruces" (Ajustes › Jugabilidad): al tachar todas las pistas de una fila/columna, o tocar una pista de una línea que ya coincide, se marcan con × sus celdas vacías. Si la pista ya se autotachó, alcanza con **un clic** para completar las cruces (todo queda tachado); otro clic deshace lo automático (saca esas cruces y destacha las pistas autotachadas).
- Al borrar arrastrando, el indicador muestra lo que suma la línea que queda a cada lado de la celda (por ejemplo "3 · 4"), no cuánto llevás borrado.
- Los nonogramas creados se guardan en el perfil (por ahora en el navegador, `src/lib/saved.ts`; luego irán con la cuenta de Google).
- Colores: Modo GZ (violeta) y Modo oscuro (negro y blanco), en Ajustes › Jugabilidad.
- Tablero de creación: se pinta la imagen (clic = rellenar, clic derecho = X, arrastrar = pintar) y las pistas se calculan en vivo.
- Barra lateral con el % pintado y el rango recomendado (45–65%).
- Botón "Verificar solución": solver por líneas + búsqueda (`src/lib/nonogram.ts`); dice si es única, múltiple o sin solución y si se resuelve solo por lógica.
- Perfil (arriba a la derecha): al tocar tu nombre se abre un menú con **Cambiar perfil**. Al lado hay un buscador **Buscar perfil**; por ahora solo lista a los jugadores (más adelante abrirá su perfil).
- Ajustes (⚙): video (pantalla completa), audio (volúmenes y canciones en `public/audio/Music`), jugabilidad (tamaño de interfaz, instrucciones de ambos lados, atajos personalizables) y otros (reproductor, contraseña del perfil). Se guardan en el navegador (`src/lib/settings.ts`).
- `npm test` corre los tests (vitest): solver y generador, semillas, trazo bloqueado, atajos, historial y la lógica pura del servidor (`server/src/roomCore.ts` y `rankingCore.ts`); `npx vite-node scripts/density.ts` mide qué % pintado da puzzles de solución única.

## Desarrollo
```
npm install
npm run dev
npm test
npm run build   # tsc --noEmit + vite build
```
Para apuntar a otro Worker: `VITE_API_URL=https://... npm run dev`.

## Inicio de sesión con Discord

Usa el mismo inicio de sesión de Gaming Zone (el Worker `gaming-zone-api`). El botón manda a `/auth/login?return=<esta página>`; Discord vuelve al Worker y este te devuelve acá con una sesión firmada (se guarda en `localStorage`, clave `nz-session`). Sin sesión se puede entrar como invitado con un nombre.

El Worker de Gaming Zone acepta esta página porque su origen figura en `EXTRA_SITES` (variable de `worker/wrangler.jsonc` en el repo de Gaming Zone, orígenes separados por coma; para probar en local se suma `http://localhost:5173`). Con eso mismo el Worker responde CORS a esta página. Ese repo lo mantiene su dueño: acá no se toca.

Desde Gaming Zone se puede entrar con la sesión ya iniciada: el enlace lleva `#gz_login=<token>` y la página lo recoge y lo guarda.

### Contraseña de perfil

La primera vez que alguien entra con Discord, la página le pide crear una contraseña (obligatoria; mínimo 6 caracteres). Después, quien entre solo con el nombre de ese perfil tiene que ponerla; los nombres que nunca entraron con Discord siguen entrando libres. Se puede cambiar en Ajustes › Otros.

La contraseña vive en el Worker de Gaming Zone (`worker/src/passwords.js`, rutas `/nz/pw/*`): solo se guarda un hash PBKDF2 con sal en el KV (`pw:<id>`), con límite de 5 intentos fallidos cada 15 minutos por perfil. No hace falta ningún secreto nuevo, solo `wrangler deploy`.

## Ranking
El botón **Ranking** 🏆 del menú abre una ventana con dos pestañas: **Tiempos récord** y **Puntos** (reservada para las partidas rankeds; todavía no hay datos).
- **Tiempos récord**: los 100 mejores tiempos por tamaño (5×5, 10×10, 15×15, 20×20, 25×25 y 30×30), separados por modo. En **Solitario** hay una lista por tamaño; en **Cooperativo** hay una por tamaño y por cantidad de jugadores (2, 3 o 4, en un desplegable). Cada tiempo muestra quién lo logró, el tamaño y la **semilla**, que se puede copiar o probar ("Probar" en solitario; "Intentar en sala" crea una sala con la semilla ya cargada). Un mismo jugador puede ocupar varios lugares.
- Solo cuentan los nonogramas **aleatorios generados por el servidor** (no las semillas cargadas, los guardados ni el mensual). En solitario hace falta sesión iniciada (Discord o contraseña de perfil); en cooperativo, de 2 a 4 jugadores.
- **El servidor elige el nonograma y mide el tiempo.** En solitario la página pide un nonograma (`POST /rank/solo/new { size }`, el servidor devuelve la semilla), avisa cuando termina la cuenta regresiva (`/rank/solo/start`, una sola vez por partida) y, al resolver, manda el tablero para que el servidor lo valide contra su semilla (`/rank/solo/finish`). Los pedidos de nonograma nuevo del mismo jugador van separados por al menos 1,5 s. En cooperativo, con un tamaño de ranking y "aleatorio", la sala genera el nonograma (el anfitrión no manda la imagen) y al terminar lo anota.
- Validaciones del servidor: densidad mínima de celdas pintadas por tamaño (`minRankDensity`, evita imágenes casi vacías) y tiempo mínimo creíble de 80 ms por celda pintada con piso de 3 s (`minSoloMs`; en equipo se divide por la cantidad de jugadores). Un script que resuelva el nonograma con un solver y espere ese mínimo todavía podría anotar un tiempo: el ranking filtra lo evidente, no es a prueba de bots.
- En la lista, cada semilla se muestra resumida (los primeros 6 caracteres y «…») y se copia completa con un click.
- **Perfiles** (`GET /rank/profile?id=<id>`, sin sesión): nonogramas resueltos (solitario y coop), tiempos récord por tablero y Elo. Se abren desde el buscador de perfiles del encabezado, desde el nombre de cada jugador en el ranking y desde «Mi perfil» en el desplegable. Las estadísticas se guardan por jugador en el Durable Object `Ranking` (`u:<id>`) y solo suman partidas verificadas por el servidor, así que no coinciden con el historial local (que incluye guardados, mensual y semillas cargadas; el perfil propio muestra ambos números). Los jugadores que ya tenían tiempos antes de los perfiles se arman desde las listas la primera vez. **El Elo está fijo en 1000** hasta que exista un modo de duelos 1 vs 1.
- Las listas viven en un Durable Object aparte (`Ranking`, `server/src/index.js`; lógica en `server/src/rankingCore.ts`). Al desplegar el Worker de salas se aplica la migración `v2` de `wrangler.jsonc`.
- Para ver cómo queda con las listas llenas sin servidor: abrir la página con `?rankmock=1` (100 tiempos inventados) o `?rankmock=40`.

## Semillas
Al crear un nonograma se muestra su **semilla** (`NZ1-<tamaño>-…`) con botón Copiar. En "Resolver nonogramas" hay un campo **Cargar semilla** para jugar la de otra persona.

## Multijugador (salas con código)
Desde el menú inicial: **Multijugador** → crear sala (código de 5 letras) o unirse con código. El host elige modo (por ahora **Cooperativo**), tamaño (hasta 50×50) y máximo de jugadores; cada jugador elige su color en el lobby. El host también puede **cargar una semilla** (esas partidas no cuentan para el ranking). Si el anfitrión sale del lobby, el siguiente que entra (o el que vuelve si todos se habían desconectado) pasa a ser anfitrión. El chat queda a la derecha. Hace falta sesión iniciada.

En la partida, las **pistas tachadas son de todos** (si una persona tacha o destacha una, los demás lo ven igual) y el **último trazo de cada jugador** se marca con un contorno de su color. Empieza con una cuenta regresiva de 3 segundos que decide el servidor.

Las salas corren en un Worker aparte con Durable Objects (`server/`):
```
cd server && npm install && npx wrangler deploy
```
- El ranking usa un segundo Durable Object (`Ranking`): hace falta volver a desplegar este Worker para que exista.
- Sesiones: el Worker llama al de Gaming Zone por el service binding `AUTH` (→ `gaming-zone-api`) en `/auth/me`; `AUTH_API` (wrangler.jsonc) es la dirección pública que se usa solo cuando no hay binding (por ejemplo en `wrangler.local.jsonc`).
- La ruta `/rooms/:code/ws` solo llega a un Durable Object con un código que pueda existir (5 letras del alfabeto de los códigos, sin I, O, 0 ni 1); cualquier otro se contesta como sala inexistente.
- En la página, `VITE_ROOMS_URL` apunta al Worker de salas (por defecto `https://nonogram-rooms.gamingzone.workers.dev`).
- Prueba local: `npx wrangler dev --local -c wrangler.local.jsonc --var AUTH_API:<url>` dentro de `server/` (esa config no usa el binding).

## Revertir cambios y atajos
Botón "↶ Revertir último cambio" (y atajo, por defecto el botón lateral del mouse "atrás"; se cambia en Ajustes → Jugabilidad → Personalizar atajos). Guarda todos los trazos del nonograma; en multijugador cada jugador revierte solo los suyos.

## Música
- `public/audio/Music/` → música del **menú**; `public/audio/Music/InGame/` → música de **partida** (resolver y coop). Se muestran por nombre de archivo, sin extensión. Agregar archivos alcanza (mp3/ogg/m4a/wav/webm).
- Se cargan a demanda: al abrir la página solo se baja el manifest; cada canción se descarga al darle play. El reproductor del header también se carga aparte (`React.lazy`).
- Ajustes → Audio: los botones "Menu Soundtrack" e "InGame Soundtrack" abren una ventana con casillas para elegir qué incluir. Ajustes → Otros: deshabilitar el reproductor (la música sigue sonando).
- Se recuerda en el navegador la pausa, el volumen, las canciones tildadas y el repetir; si quedó en pausa no arranca sola.

## Fuentes
Las tipografías (Bungee, Chakra Petch y Hanken Grotesk) están autoalojadas con `@fontsource/*` (solo el subconjunto latino, `font-display: swap`): la página no pide nada a Google Fonts.
