<h1 align="center">🖤 Rory Mercury Bot</h1>

<p align="center"><i>Bot de WhatsApp con temática gótica de Rory Mercury — versión mejorada y personalizada (base original en Créditos)</i></p>

<p align="center">
  <img src="./src/RoryMercury.jpg" width="100%"/>
</p>

<p align="center">
  <img src="./src/assets/rory-gif-1.gif" width="100%"/>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js"/>
  <img src="https://img.shields.io/badge/Baileys-7%20MultiDevice-25D366?style=for-the-badge&logo=whatsapp"/>
  <img src="https://img.shields.io/badge/Comandos-149%2B-blueviolet?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/Sub--Bots-Sin%20duplicados-ff69b4?style=for-the-badge"/>
  <a href="https://github.com/Chuy-RoDev/GateRory-Mercury-Bot/actions/workflows/sintaxis.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/Chuy-RoDev/GateRory-Mercury-Bot/sintaxis.yml?style=for-the-badge&label=CI%20Sintaxis"/>
  </a>
  <img src="https://img.shields.io/badge/Termux%20%26%20Cloud%20Shell-OK-4285F4?style=for-the-badge"/>
</p>

---

## `❕ Información 🖤`

**Rory-Mercury-Bot** es un bot de WhatsApp basado en **Node.js** con la librería **@whiskeysockets/Baileys 7**. **149 comandos** (con **573 alias** en total) organizados en 11 categorías con temática gótica, listo para correr en **Termux (Android)**, **Cloud Shell** o cualquier **VPS Linux**.

🚫 Este proyecto **NO** está afiliado a WhatsApp ni WhatsApp LLC.

---

## ✨ Novedades de esta versión

- 🤖 **Sub-bots sin respuestas dobles** — se corrigió y probó el problema de que contesten el principal y el sub-bot a la vez: `/setprimary` ahora se ejecuta **una sola vez** (dedupe por id de mensaje), los comandos exentos dejaron de duplicarse (antes `/claim` tiraba rolls repetidos), la media sin texto ya no dispara los hooks por duplicado y el sub-bot con primacía conserva su prefijo propio. El detalle está en [Sub-Bots](#-sub-bots-jadibot).
- ⚡ **Instalación en un comando** — `bash instalar.sh` detecta si estás en **Termux**, **Cloud Shell** o un **VPS**, revisa que tengas Node 20 e instala ffmpeg y las dependencias por su cuenta.
- 🧹 **Mantenimiento y limpia** — arreglé un vergo de bugs que no había arreglado por flojera: se quitaron **APIs, comandos que no usé y como 50 archivos**, stickers con audio añadidos y muchas cosas más.
- 🛡️ **Protección y reconexión** — limitador por usuario, el bot **hace como que escribe**, tiene reconexión y avisa al owner si algo falla.
- ✅ **Todo revisado** — se revisaron todos los comandos (158 plugins, +1400 ejecuciones de simulación), todo testeado y corregido. **No debería fallar el socket ni el sub-bot.**
- 🪶 **Repositorio ligero** — sí bro, repo liviano: lo demás que necesites instalar, **no**. Unos 27 MB con todo y los gifs HD de Rory, sin `node_modules` ni datos sensibles en el historial.
- 🎴 **Gacha** — pocos personajes de momento, pensado añadir más a futuro.
- 🚀 **Descargas re-reparadas** — las APIs de descargas se mueren seguido, así que cada comando (YouTube, TikTok, Instagram, Facebook, ChatGPT, MediaFire, Spotify, Pinterest, subidas y gifs) se probó en vivo contra 4 bots conocidos y quedó con cadena de respaldo: si una API se cae, la siguiente entra sola.
- 🤖 **Robot de CI** — en cada push un workflow revisa la sintaxis de todos los `.js` (no ejecuta nada del bot).

<p align="center">
  <img src="./src/assets/rory-gif-4.gif" width="100%"/>
</p>

---

## 🤖 Sub-Bots (Jadibot)

Convierte tu cuenta en un bot secundario ligado a la sesión principal. **Un mensaje = una respuesta**: la regla de oro de esta versión.

### Crear un Sub-Bot

| Comando | Qué hace |
|---|---|
| `/jadibot` · `/subbot` · `/serbot` · `/qr` | Vincula tu cuenta escaneando un **QR** (sigue en beta, intentando arreglarlo) |
| `/code` | Te vincula con un **código de 8 dígitos** |
| `/infobot` | Muestra los **sockets activos** y cómo andan |
| `/setprimary @bot` | Define **quién será el bot del grupo** |
| `/botresetall` | Reinicia el bot (**pfp, nombre, moneda**) |

### ¿Quién responde qué? (comprobado con simulación)

| Mensaje en el grupo | 🖤 Principal | 🤖 Sub-Bot |
|---|---|---|
| `/menu` (prefijo estándar) | ✅ responde si es el primario | ❌ calla |
| `P/menu` (su prefijo propio) | ❌ calla | ✅ responde |
| Foto/sticker **sin texto** | ✅ solo si es primario | ❌ calla |
| Foto con caption `P/sticker` | ❌ | ✅ responde |
| `/setprimary` | ✅ **una sola vez**, quien sea primario | ❌ (dedupe por id) |
| Sub muerto con primacía | ✅ hereda el grupo automáticamente | — |

> Los subs responden con **su prefijo propio**: la inicial o el nombre completo de la cuenta + `/` — ejemplos: `P/menu`, `pedro/menu`. El primario además acepta los prefijos estándar (`/ : 💙`).

```mermaid
flowchart TD
    M["💬 Mensaje en el grupo"] --> R{"Router: ¿quién es el primario del chat?"}
    R -->|"prefijo estándar / : 💙"| P["🖤 El primario responde"]
    R -->|"prefijo propio del sub (P/…)"| S["🤖 Ese sub responde"]
    R -->|"media sin texto"| G["Solo lo procesa el primario<br/>(cero XP/hooks duplicados)"]
    P -.->|"si el primario muere"| H["El principal hereda el grupo solo"]
```

> 🔧 *Si el dueño quiere bloquear que usen `/jadibot`: `/jadibotmd off` (owners). El límite es de **50 subs activos**.*

---

## 🛡️ Créditos

| Rol | Encargado | Enlace |
|---|---|---|
| **Creadora Original** | Arlette Xz | [Shiroko-Bot](https://github.com/Arlette-Xz/Shiroko-Bot/) |
| **Modding & Edición** | Pérez / Chuy | [Chuy-RoDev](https://github.com/Chuy-RoDev) |

---

## ✦ Comandos pulidos esta versión

| Comando | Qué hace |
|---|---|
| `/personalidad rory\|generico` | Le puse textos **como si fuera la waifu** — si la quieres comportando como un bot normal: `/personalidad generico` |
| `/s` · `/saudio` · `/smax` · `/shd` | **Sticker, sticker con audio y sticker en máxima calidad.** Videos de hasta **15 s** renderizados a **512x512**; si falla, avisa. `/shd` hace lo mismo que `/smax`. Acepta imagen, sticker (re-marca sin re-encodar) y URLs, con marca personalizada `pack • autor` y deadline de 4 min para que nunca se cuelgue |
| `/ia` · `/chatgpt` | Funciona — con límite de **45 s** por la API gratis (cola incluida para que la respuesta no se corte) |
| `/update` · `/fix` · `/actualizar` · `/up` | Actualiza a la última versión de **GitHub**; si corre en **pm2**, lo reinicia. Reporta los archivos que cambiaron y detecta conflictos locales |
| `/twitter` · `/x` | Vía FxTwitter con respaldo vxtwitter — video, foto y **álbum de varias fotos** |

---

## 🛡️ Protección antiban (integrada)

El bot trae una capa que trabaja sola para **parecer más humano y evitar el baneo**:

| Protección | Qué hace |
|---|---|
| **Visto automático** | Marca ✓✓ **solo a los comandos que le llegan en grupos** y va a atender — nunca en privados, ni a mensajes normales ni estados, con pausa humana (0.3–1.2s). SOLO visto a comandos: funciona siempre y evita baneos |
| **Rate limiter** | Cooldown cortito (0.4s) siempre para responder rápido; si alguien empieza a spamear (5+ comandos/min) sube a 2.5s, y si pasa de 8/min lo castiga con 10s. Owners y premium van sin límite |
| **Cooldown por comando** | Si se satura mucho un grupo, se ralentiza para evitar bans (con idea de añadir un comando para quitar ese límite) |
| **Typing humano** | Antes de responder muestra "escribiendo..." con duración proporcional al texto y pausas naturales |
| **Envíos espaciados** | Normal: ~100ms entre envíos, cuando hay saturación vuelve al peak 350–900ms, y si hay sobrecarga de RAM se duplican |
| **Watchdog de conexión** | Si la sesión entra en bucle de reconexión, espacia los reintentos (backoff), ante cierres fatales (401/403/405/440) pausa 10 minutos y avisa al owner con la causa |
| **Vigilante de sobrecarga** | Si la RAM o el lag se disparan, entra en modo preservación 5 minutos y avisa al owner (máx 1 aviso/hora) |
| **Circuit breaker** | Un plugin que falle 5 veces en un minuto entra en cuarentena 2 minutos en vez de tirar spam de errores |
| **Errores a la vista** | Si algo explota o no responde, guarda el plugin con error en `src/json/plugin-errors.log` y le envía mensaje al owner |

Todo es local (`lib/antiban.js`), sin dependencias nuevas, y se puede desactivar con `global.antibanCfg.enabled = false` en `src/config.js`.

<p align="center">
  <img src="./src/assets/rory-gif-2.gif" width="100%"/>
</p>

---

## 📥 Instalación

### ⚡ Rápida — un solo comando (Termux, Cloud Shell o VPS)

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
bash instalar.sh
```

El script detecta tu entorno, verifica Node 20+, instala ffmpeg si falta y ejecuta `npm install`. Cuando termine, arranca:

```bash
bash start.sh
```

<p align="center">
  <a href="https://f-droid.org/es/packages/com.termux/"><img src="https://img.shields.io/badge/DESCARGAR-Termux-black?style=for-the-badge&logo=android"/></a>
  <a href="https://shell.cloud.google.com/"><img src="https://img.shields.io/badge/ABRIR-Cloud%20Shell-4285F4?style=for-the-badge&logo=google-cloud"/></a>
</p>

<details>
<summary><b>✰ Instalación Manual (Termux)</b></summary>

### Paso 1 — Permisos y dependencias

```bash
termux-setup-storage
```

```bash
apt update && apt upgrade -y && pkg install -y git nodejs ffmpeg imagemagick yarn build-essential python
```

### Paso 2 — Clonar el repositorio

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
```

### Paso 3 — Aprobar scripts de instalación nativos

```bash
npm approve-scripts @whiskeysockets/baileys && npm approve-scripts sharp && npm approve-scripts protobufjs
```

> Necesita **npm 11 o superior**. En versiones anteriores los scripts se ejecutan solos y este paso se puede saltar.

### Paso 4 — Instalar dependencias

```bash
npm install
```

### Paso 5 — Iniciar el bot

```bash
npm start
```

> Si aparece `(Y/I/N/O/D/Z) [default=N]` usa `"y"` y luego `ENTER`.

---

### ⏱️ Mantener activo con PM2

```bash
termux-wake-lock && npm i -g pm2 && pm2 start index.js -- --session TuNombre && pm2 save && pm2 logs
```

> Reemplaza `TuNombre` por el nombre de tu sesión. Ejemplo: `Principal`, `Rory`, `Chuy`.

---

### ♻️ Si el bot se detiene y quieres reiniciarlo

```bash
cd GateRory-Mercury-Bot && npm start
```

### 🔑 Si necesitas un nuevo código QR o de vinculación

```bash
cd GateRory-Mercury-Bot && rm -rf Sessions/Principal && npm start
```

</details>

<details>
<summary><b>✰ Instalación en Google Cloud Shell</b></summary>

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
```

```bash
npm install
```

```bash
node index.js -- --session TuNombre
```

> Reemplaza `TuNombre` por el nombre de tu sesión. Ejemplo: `Tonaituh`, `Miku`, `Rory`.

### ⏱️ Mantener activo con PM2

```bash
npm i -g pm2 && pm2 start index.js -- --session TuNombre && pm2 save && pm2 logs
```

> Cloud Shell cierra sesión por inactividad. Con PM2 se mantiene mientras la pestaña esté abierta.

</details>

<p align="center">
  <img src="./src/assets/rory-gif-5.gif" width="100%"/>
</p>

---

## ⚙️ Configuración

Edita `src/config.js`:

| Variable | Descripción | Ejemplo |
|---|---|---|
| `global.owner` | Tu número con código de país | `["58XXXXXXXXXX"]` |
| `global.botname` | Nombre del bot | `"Rory Mercury"` |
| `global.prefix` | Prefijos de comandos | `[":", "💙", "/"]` |
| `global.currency` | Moneda del sistema RPG | `"Soul-Coins 🖤"` |
| `global.modes.nsfw` | NSFW activado por defecto | `false` |
| `global.modes.gacha` | Gacha activado por defecto | `true` |
| `global.modes.economy` | Economía activada por defecto | `true` |
| `global.modes.welcome` | Bienvenida activada por defecto | `false` |
| `global.modes.antilink` | Antilink activado por defecto | `false` |

> El bot acepta **tres prefijos**: `:`, `💙` y `/` — ejemplos: `:menu`, `💙menu`, `/menu`.

### 🔐 Opcional: `.env` (números de owners fuera del código)

Copia `.env.example` a `.env` en la raíz del bot y define:

| Variable | Qué controla |
|---|---|
| `OWNER_NUMBERS` | Owners separados por coma, **sin `+`** — el primero es el dueño real |
| `OWNER_SUITTAG` | El número que responde al suittag |

> Si no existe el `.env`, el bot usa los números de fábrica de `src/config.js` y funciona igual.

> 🗂️ Los scripts de mantenimiento que no son parte del bot (`dedup.js`, `populate.js`, parches antiguos) viven en **`extras/`** — ver `extras/README.md`.

---

## 📌 Notas importantes

- El bot responde en **privados y grupos**, los comandos de administración solo funcionan en grupos y requieren ser admin
- El owner puede operar desde privado con: `restart`, `update`, `join`, `reload`
- Si el bot reacciona con ⏳ a un comando es el **rate-limiter antiban** trabajando — espera unos segundos, owners y premium no tienen límite
- Cloud Shell cierra sesión por inactividad — la sesión queda guardada en `Sessions/`
- `ffmpeg` puede perderse entre sesiones — el bot lo reinstala automáticamente al arrancar
- La base de datos es compartida entre todas las sesiones (`src/database/database.json`)
- El NSFW está **desactivado por defecto** — actívalo por grupo con `/nsfw enable` (admins) y desactívalo con `/nsfw disable`
- El sistema de economía y gacha son **independientes por grupo**
- Con sub-bots activos, **un mensaje recibe una sola respuesta** — si ves que un grupo queda mudo tras `/setprimary`, recuerda: quien tenga la primacía atiende los prefijos estándar, y los subs siguen atendiendo el suyo (`P/…`)
- En Termux, los errores `Bad MAC` al inicio son normales si vienes de una sesión de Cloud Shell — desaparecen solos conforme los contactos interactúan con el bot

<p align="center">
  <img src="./src/assets/rory-gif-3.gif" width="100%"/>
</p>

---

<details>
<summary><b>🖤 FUNCIONES</b></summary>

```
╭─────────────────────────────────────────
│  🖤  RORY MERCURY BOT — MÓDULOS
├─────────────────────────────────────────
│
│  🗂️  INFO & UTILIDADES
│  ✦ Menú, ping, estado del sistema, créditos
│  ✦ ChatGPT / IA integrada
│  ✦ Stickers (imagen / video / gif / URL)
│  ✦ Traductor, calculadora, letra de canciones
│  ✦ FakeWapp, fetch, speedtest, ssweb
│  ✦ Subir archivos a URL (file.io)
│  ✦ Ver imágenes viewonce, clonar repos
│  ✦ Info de IPs, números y usuarios LID
│
│  🎮  DIVERSIÓN
│  ✦ Medidores: gay · emo · hetero · puta
│  ✦ Compatibilidad / ship entre usuarios
│  ✦ 8ball, impostor, top10 aleatorio
│  ✦ AFK / modo ausente, adivinanzas
│  ✦ Imágenes para parejas/amigos (ppccpp)
│
│  🎌  ANIME
│  ✦ +80 reacciones animadas en mp4
│     hug · kiss · slap · cry · dance · bite...
│  ✦ Info de animes y waifus aleatorias
│
│  🔞  NSFW  ── requiere /nsfw enable (admins)
│  ✦ Rule34 con tags (imagen y video)
│  ✦ +18 reacciones con videos
│  ✦ Descarga de Xvideos
│
│  📥  DESCARGAS
│  ✦ YouTube (audio, video y búsqueda)
│  ✦ Spotify, Apple Music
│  ✦ TikTok, Instagram, Facebook, Twitter/X
│  ✦ Pinterest, MediaFire, MEGA, ModAPK
│  ✦ Búsqueda y descarga de imágenes
│
│  🎴  GACHA
│  ✦ Roll, claim y harem de personajes
│  ✦ Tienda, venta e intercambio de waifus
│  ✦ Proteger, regalar y robar personajes
│  ✦ Votar y ver top global de personajes
│  ✦ Favoritos, listas de serie y info
│
│  💰  ECONOMÍA RPG  (Soul-Coins 🖤)
│  ✦ Balance, banco, depósito y retiro
│  ✦ Casino, ruleta, coinflip, slots
│  ✦ Trabajar, crimen, minería, pesca, caza
│  ✦ Aventuras, mazmorras, cofres, curar salud
│  ✦ Robar monedas, dar monedas
│  ✦ Recompensas diaria, semanal y mensual
│  ✦ Ranking económico del grupo
│
│  👤  PERFIL
│  ✦ Ver y editar perfil personal
│  ✦ Niveles, experiencia y leaderboard
│  ✦ Top 10 del grupo
│  ✦ Matrimonio y adopción
│  ✦ Foto de perfil, descripción, género
│  ✦ Fecha de cumpleaños, waifu favorita
│
│  👥  GRUPOS  ── solo administradores
│  ✦ Hidetag / tagall — mención masiva
│  ✦ Usuarios activos del grupo
│  ✦ Kick, add, mute, warn, ban
│  ✦ Promote, demote, kicknum por país
│  ✦ Antilink, modo admin, antiraid
│  ✦ Abrir / cerrar grupo
│  ✦ Bienvenida y despedida personalizadas
│  ✦ Info del grupo, cambiar nombre/foto/desc
│  ✦ Prefijo propio por grupo
│  ✦ Restablecer enlace de invitación
│  ✦ Publicar tu grupo en gruposwats.com (asistente guiado)
│
│  🤖  BOTS & SOCKETS
│  ✦ Sub-bots con QR o código
│  ✦ Lista de bots, info de sockets
│  ✦ Cambiar banner, nombre, foto del bot
│  ✦ Cambiar moneda, bot primario y prefijo
│  ✦ Join/salir a grupos, self/public, reload
│  ✦ Reset total de configuración por grupo
│
│  🔧  OWNER  ── solo creador
│  ✦ Ban/unban, exec, restart, update
│  ✦ Backup, savefiles, onlycc, tourl
│  ✦ Dar waifus, editar personajes del sistema
│  ✦ Autoadmin, gestión de grupos
│
╰─────────────────────────────────────────
```

</details>

---

<p align="center"><b>🖤 Hecho con cuero negro y votos a Emroy</b></p>

> 🖤 *Base original por Arlette Xz — Modificado y mantenido por Pérez / Chuy*

<p align="center">
  <img src="https://img.shields.io/badge/%C2%A1Un%20mensaje%2C%20una%20respuesta!-Principal%20%26%20Sub--Bots-ff69b4?style=flat-square"/>
</p>
