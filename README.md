<div align="center">

# Rory Mercury Bot

*Bot de WhatsApp con temática gótica, inspirado en Rory Mercury.*
*Versión mejorada y personalizada. La base original se encuentra en [Créditos](#créditos).*

<img src="./src/RoryMercury.jpg" width="100%" alt="Rory Mercury Bot"/>

<br/>

<img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white"/>
<img src="https://img.shields.io/badge/Baileys-7%20MultiDevice-25D366?style=for-the-badge&logo=whatsapp&logoColor=white"/>
<img src="https://img.shields.io/badge/Comandos-149%2B-blueviolet?style=for-the-badge"/>
<img src="https://img.shields.io/badge/Sub--Bots-Sin%20duplicados-ff69b4?style=for-the-badge"/>
<a href="https://github.com/Chuy-RoDev/GateRory-Mercury-Bot/actions/workflows/sintaxis.yml">
  <img src="https://img.shields.io/github/actions/workflow/status/Chuy-RoDev/GateRory-Mercury-Bot/sintaxis.yml?style=for-the-badge&label=CI%20Sintaxis"/>
</a>
<img src="https://img.shields.io/badge/Termux%20%26%20Cloud%20Shell-OK-4285F4?style=for-the-badge"/>

</div>

---

## Índice

| | | |
|---|---|---|
| [Sobre el proyecto](#sobre-el-proyecto) | [Novedades](#novedades-de-esta-versión) | [Sub-Bots](#sub-bots-jadibot) |
| [Comandos destacados](#comandos-destacados) | [Protección antiban](#protección-antiban) | [Antiraid](#antiraid) |
| [Instalación](#instalación) | [Configuración](#configuración) | [Notas importantes](#notas-importantes) |
| [Módulos](#módulos) | [Créditos](#créditos) | | |

---

## Sobre el proyecto

Rory-Mercury-Bot es un bot de WhatsApp construido con **Node.js** y la librería **@whiskeysockets/Baileys 7**. Reúne **149 comandos** (con **573 alias** en total) organizados en **11 categorías** temáticas, y está listo para correr en **Termux (Android)**, **Google Cloud Shell** o cualquier **VPS Linux**.

| Comandos | Alias | Categorías | Plugins revisados |
|:---:|:---:|:---:|:---:|
| 149 | 573 | 11 | 157 |

> Este proyecto **no** está afiliado a WhatsApp ni a WhatsApp LLC.

<div align="center">
  <img src="./src/assets/rory-gif-1.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Novedades de esta versión

- **Antiraid de verdad.** El bot registra cuándo entra cada miembro: si un admin le da admin a un recién llegado, queda en vigilancia y se avisa a todos los admins; si ese admin degrada a alguien, el bot degrada automáticamente al vigilado y a quien lo promovió. Se configura por grupo con `/antiraid on [horas]`. Más detalles en [Antiraid](#antiraid).
- **Sub-bots sin respuestas dobles.** Corregimos el caso en que el bot principal y un sub-bot contestaban al mismo tiempo. Ahora `/setprimary` se ejecuta una sola vez (deduplicado por id de mensaje), los comandos exentos ya no se repiten (antes `/claim` lanzaba tiradas duplicadas), la media sin texto no dispara los hooks dos veces y el sub-bot con primacía conserva su propio prefijo. Más detalles en [Sub-Bots](#sub-bots-jadibot).
- **Instalación en un solo comando.** `bash instalar.sh` detecta si estás en **Termux**, **Cloud Shell** o un **VPS**, verifica Node 20, instala ffmpeg y las dependencias.
- **Mantenimiento general.** Se corrigieron **51 archivos**, se eliminaron APIs y comandos sin uso y se añadieron stickers con audio.
- **Protección y reconexión.** Incluye limitador por usuario, indicador de escritura humano, reconexión automática y aviso al owner cuando algo falla.
- **Revisión completa.** Todos los comandos fueron revisados (157 plugins y más de 1 400 ejecuciones de simulación). El socket y los sub-bots deberían mantenerse estables.
- **Repositorio liviano.** Unos 27 MB con todo incluido, incluidos los GIFs en HD. No contiene `node_modules` ni datos sensibles en el historial.
- **Gacha.** Por ahora hay pocos personajes, con planes de ampliar el catálogo.
- **Descargas reforzadas.** Las APIs de descarga suelen caerse, así que cada comando (YouTube, TikTok, Instagram, Facebook, ChatGPT, MediaFire, Spotify, Pinterest, subidas y GIFs) se probó contra cuatro bots conocidos y cuenta con una cadena de respaldo. Si una API falla, la siguiente responde de forma automática.
- **Integración continua.** En cada push, un workflow revisa la sintaxis de todos los archivos `.js`. No ejecuta nada del bot.

<div align="center">
  <img src="./src/assets/rory-gif-4.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Sub-Bots (Jadibot)

Puedes convertir tu cuenta en un bot secundario vinculado a la sesión principal. La regla de esta versión es simple: **un mensaje, una respuesta**.

### Crear un Sub-Bot

| Comando | Qué hace |
|---|---|
| `/jadibot` · `/subbot` · `/serbot` · `/qr` | Vincula tu cuenta escaneando un **código QR** (en beta, seguimos mejorándolo) |
| `/code` | Vincula tu cuenta con un **código de 8 dígitos** |
| `/infobot` | Muestra los **sockets activos** y su estado |
| `/setprimary @bot` | Define **qué bot atiende el grupo** |
| `/botresetall` | Restablece la configuración del grupo (**nombre, banner y moneda**) a los valores de fábrica |

### ¿Quién responde a cada mensaje?

Comportamiento comprobado mediante simulación:

| Mensaje en el grupo | Principal | Sub-Bot |
|---|---|---|
| `/menu` (prefijo estándar) | Responde si es el primario | No responde |
| `P/menu` (prefijo propio) | No responde | Responde |
| Foto o sticker **sin texto** | Responde solo si es el primario | No responde |
| Foto con caption `P/sticker` | No responde | Responde |
| `/setprimary` | Responde **una sola vez**, quien tenga la primacía | No responde (deduplicado por id) |
| Sub-bot caído con primacía | Hereda el grupo de forma automática | (no aplica) |

> Los sub-bots responden con **su propio prefijo**: la inicial o el nombre completo de la cuenta seguido de `/`. Por ejemplo, `P/menu` o `pedro/menu`. El bot principal además acepta los prefijos estándar `/`, `:` y `🖤`.

> Si el owner quiere impedir el uso de `/jadibot`, puede ejecutar `/jadibotmd off`. El límite es de **50 sub-bots activos**.

---

## Comandos destacados

| Comando | Qué hace |
|---|---|
| `/personalidad rory` · `/personalidad generico` | Cambia la personalidad de las respuestas. `rory` usa un tono de personaje, y `generico` comporta al bot como un asistente común |
| `/s` · `/saudio` · `/smax` · `/shd` | Crea **stickers**, **stickers con audio** y stickers en **máxima calidad**. Los videos de hasta **15 segundos** se renderizan a **512×512** y, si algo falla, el bot lo informa. `/shd` funciona igual que `/smax`. Acepta imágenes, stickers (se re-marcan sin recodificar) y URLs, con marca personalizada `pack • autor` y un límite de 4 minutos para evitar bloqueos |
| `/ia` · `/chatgpt` | Consulta a la IA integrada, con un límite de **45 segundos** por la API gratuita y cola de espera para que la respuesta no se corte |
| `/update` · `/fix` · `/actualizar` · `/up` | Actualiza el bot desde **GitHub**. Si corre con **pm2**, lo reinicia. Informa qué archivos cambiaron y detecta conflictos locales |
| `/twitter` · `/x` | Descarga desde X mediante FxTwitter, con respaldo en vxtwitter. Soporta video, foto y **álbumes de varias imágenes** |

---

## Protección antiban

El bot incluye una capa de protección que actúa de forma automática para comportarse de manera más natural y reducir el riesgo de baneo.

| Protección | Funcionamiento |
|---|---|
| **Visto automático** | Marca los mensajes como vistos en grupos, únicamente cuando se ejecuta un comando (con una pausa humana de 0.3 a 1.2 s) |
| **Limitador de frecuencia** | Aplica un cooldown de 0.4 s. Si alguien envía 5 o más comandos por minuto, sube a 2.5 s. Si continúa, pasa a 8 por minuto y aplica una penalización de 10 s. Owners y usuarios premium no tienen límite |
| **Cooldown por comando** | Si un grupo se satura, las respuestas se ralentizan para evitar el baneo del socket. Esta función se puede retirar en una versión futura |
| **Indicador de escritura** | Antes de responder, el bot muestra que está escribiendo, simulando a una persona |
| **Envíos espaciados** | Envía comandos cada 100 ms. Si el sistema se satura, la pausa sube a entre 350 y 900 ms |
| **Vigilancia de conexión** | Si la sesión entra en un ciclo de reconexiones, aplica pausas crecientes (backoff) en vez de martillear los servidores. Tras un código fatal (401/403/405/440/411) o 5 reintentos fallidos, espera 10 minutos antes de volver a intentar; cuando la sesión se reestablece, avisa al owner con la causa exacta |
| **Vigilancia de memoria** | Si el consumo de RAM o el lag del sistema crece de forma excesiva, ralentiza los envíos durante 5 minutos (modo preservación) y notifica al owner |
| **Cortacircuitos** | Si un plugin o comando falla 5 veces en un minuto, se desactiva temporalmente durante 2 minutos |
| **Registro de errores** | Los errores se guardan en `src/json/plugin-errors.log` y se envían al owner |

Toda la lógica vive en `lib/antiban.js`, sin dependencias adicionales. Para desactivarla, establece `global.antibanCfg.enabled = false` en `src/config.js`.

## Antiraid

Protección contra la táctica de raid clásica: un admin corrupto (o engañado) le da admin a una cuenta recién llegada y esa cuenta empieza a degradar gente.

| Momento | Qué hace el bot |
|---|---|
| **Cada miembro nuevo** | Registra la hora de ingreso de cada miembro que entra al grupo |
| **Promoción sospechosa** | Si un admin le da admin a alguien con menos de X tiempo en el grupo (24 h por defecto), el nuevo admin queda *en vigilancia* y el bot menciona a todos los admins para que confirmen la acción |
| **Abuso del vigilado** | Si ese admin vigilado le quita el admin a alguien, el bot le quita el admin a él **y a quien lo promovió**, automáticamente, y alerta a los admins para revisar si fue un falso positivo o actuó bien |

- Se activa por grupo con `/antiraid on` (solo el propietario del bot). La ventana se cambia con `/antiraid on 12` (12 horas) y el estado se consulta con `/antiraid estado`.
- Cero falsos positivos: nunca acusa a miembros cuyo ingreso no pudo registrar (por ejemplo, los que ya estaban en el grupo antes de activarlo), ni cuenta las promociones o degradaciones que el bot hace por sus propios comandos (`/promover`, `/quitarpoder`).
- Si el bot no es admin en el grupo, no puede quitar rangos: la alerta sale igual, avisando a los admins de la situación.

<div align="center">
  <img src="./src/assets/rory-gif-2.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Instalación

### Rápida: un solo comando (Termux, Cloud Shell o VPS)

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
bash instalar.sh
```

El script detecta tu entorno, verifica Node 20 o superior, instala ffmpeg si hace falta y ejecuta `npm install`. Al terminar, inicia el bot con:

```bash
bash start.sh
```

<div align="center">

<a href="https://f-droid.org/es/packages/com.termux/"><img src="https://img.shields.io/badge/DESCARGAR-Termux-black?style=for-the-badge&logo=android"/></a>
<a href="https://shell.cloud.google.com/"><img src="https://img.shields.io/badge/ABRIR-Cloud%20Shell-4285F4?style=for-the-badge&logo=google-cloud"/></a>

</div>

<details>
<summary><b>Instalación manual en Termux</b></summary>

<br/>

**Paso 1. Permisos y dependencias**

```bash
termux-setup-storage
```

```bash
apt update && apt upgrade -y && pkg install -y git nodejs ffmpeg imagemagick yarn build-essential python
```

**Paso 2. Clonar el repositorio**

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
```

**Paso 3. Aprobar los scripts de instalación nativos**

```bash
npm approve-scripts @whiskeysockets/baileys && npm approve-scripts sharp && npm approve-scripts protobufjs
```

> Este paso requiere **npm 11 o superior**. En versiones anteriores, los scripts se ejecutan solos y puedes omitirlo.

**Paso 4. Instalar dependencias**

```bash
npm install
```

**Paso 5. Iniciar el bot**

```bash
npm start
```

> Si aparece `(Y/I/N/O/D/Z) [default=N]`, escribe `y` y presiona ENTER.

</details>

### Mantener el bot activo con PM2

```bash
termux-wake-lock && npm i -g pm2 && pm2 start index.js -- --session TuNombre && pm2 save && pm2 logs
```

> Reemplaza `TuNombre` por el nombre de tu sesión, por ejemplo `Principal`, `Rory` o `Chuy`.

### Reiniciar el bot o generar un nuevo código de vinculación

| Situación | Comando |
|---|---|
| El bot se detuvo | `cd GateRory-Mercury-Bot && npm start` |
| Necesitas un nuevo QR o código | `cd GateRory-Mercury-Bot && rm -rf Sessions/Principal && npm start` |

<details>
<summary><b>Instalación en Google Cloud Shell</b></summary>

<br/>

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
```

```bash
npm install
```

```bash
node index.js -- --session TuNombre
```

> Reemplaza `TuNombre` por el nombre de tu sesión, por ejemplo `Tonaituh`, `Miku` o `Rory`.

**Mantener el bot activo con PM2**

```bash
npm i -g pm2 && pm2 start index.js -- --session TuNombre && pm2 save && pm2 logs
```

> Cloud Shell cierra la sesión por inactividad. Con PM2, el bot se mantiene activo mientras la pestaña permanezca abierta.

</details>

<div align="center">
  <img src="./src/assets/rory-gif-5.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Configuración

Edita el archivo `src/config.js`:

| Variable | Descripción | Ejemplo |
|---|---|---|
| `global.owner` | Tu número con código de país | `["58XXXXXXXXXX"]` |
| `global.botname` | Nombre del bot | `"Rory Mercury"` |
| `global.prefix` | Prefijos de los comandos | `["/", ":", "🖤"]` |
| `global.currency` | Moneda del sistema RPG | `"Soul-Coins 🖤"` |
| `global.modes.nsfw` | NSFW activado por defecto | `false` |
| `global.modes.gacha` | Gacha activado por defecto | `true` |
| `global.modes.economy` | Economía activada por defecto | `true` |
| `global.modes.welcome` | Bienvenida activada por defecto | `false` |
| `global.modes.antilink` | Antilink activado por defecto | `false` |

> El bot acepta tres prefijos: `/`, `:` y `🖤`. Por ejemplo, `/menu`, `:menu` o `🖤menu`.

### Opcional: archivo `.env`

Si prefieres mantener los números de los owners fuera del código, copia `.env.example` a `.env` en la raíz del bot y define:

| Variable | Qué controla |
|---|---|
| `OWNER_NUMBERS` | Números de los owners separados por comas, **sin el signo `+`**. El primero es el dueño principal |
| `OWNER_SUITTAG` | Número que responde al suittag |

> Si no existe el archivo `.env`, el bot usa los números definidos en `src/config.js` y funciona de la misma manera.

> Los scripts de mantenimiento que no forman parte del bot (`dedup.js`, `populate.js` y parches antiguos) se encuentran en la carpeta **`extras/`**. Consulta `extras/README.md` para más información.

---

## Notas importantes

- El bot responde en **chats privados y grupos**. Los comandos de administración solo funcionan en grupos y requieren que quien los ejecuta sea admin.
- El owner puede operar desde un chat privado con `restart`, `update`, `join` y `reload`.
- Si el bot reacciona con ⏳ a un comando, el **limitador antiban** está activo. Espera unos segundos. Los owners y usuarios premium no tienen límite.
- Si el bot "no hace caso" a alguien, revisa si está activo el **modo admin** (`/onlyadmin`) o el **modo solo creador** (`/onlycc`). Ahora el bot avisa qué modo está activo y con qué comando se quita en vez de quedarse callado.
- Cloud Shell cierra la sesión por inactividad, pero la sesión queda guardada en `Sessions/`.
- `ffmpeg` puede perderse entre sesiones. El bot lo reinstala automáticamente al iniciar.
- La base de datos es compartida entre todas las sesiones (`src/database/database.json`).
- El NSFW viene **desactivado por defecto**. Actívalo por grupo con `/nsfw enable` (solo admins) y desactívalo con `/nsfw disable`.
- Los sistemas de economía y gacha son **independientes en cada grupo**.
- Con sub-bots activos, **cada mensaje recibe una sola respuesta**. Si un grupo queda en silencio después de `/setprimary`, recuerda que el bot con primacía atiende los prefijos estándar y los sub-bots siguen atendiendo su propio prefijo (`P/…`).
- En Termux, los errores `Bad MAC` al inicio son normales si vienes de una sesión de Cloud Shell. Desaparecen solos a medida que los contactos interactúan con el bot.

<div align="center">
  <img src="./src/assets/rory-gif-3.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Módulos

<details>
<summary><b>Ver los módulos completos</b></summary>

```
╭─────────────────────────────────────────
│  RORY MERCURY BOT · MÓDULOS
├─────────────────────────────────────────
│
│  INFO Y UTILIDADES
│  ✦ Menú, ping, estado del sistema, créditos
│  ✦ ChatGPT e IA integrada
│  ✦ Stickers (imagen, video, GIF o URL)
│  ✦ Traductor, calculadora, letras de canciones
│  ✦ FakeWapp, fetch, speedtest, ssweb
│  ✦ Subida de archivos a URL (file.io)
│  ✦ Visualización de imágenes viewonce, clonado de repos
│  ✦ Información de IPs, números y usuarios LID
│
│  DIVERSIÓN
│  ✦ Medidores: gay, emo, hetero, puta
│  ✦ Compatibilidad y ship entre usuarios
│  ✦ 8ball, impostor, top 10 aleatorio
│  ✦ AFK, modo ausente, adivinanzas
│  ✦ Imágenes para parejas y amigos (ppccpp)
│
│  ANIME
│  ✦ Más de 80 reacciones animadas en mp4
│     hug · kiss · slap · cry · dance · bite...
│  ✦ Información de animes y waifus aleatorias
│
│  NSFW · requiere /nsfw enable (admins)
│  ✦ Rule34 con etiquetas (imagen y video)
│  ✦ Más de 18 reacciones con videos
│  ✦ Descarga desde Xvideos
│
│  DESCARGAS
│  ✦ YouTube (audio, video y búsqueda)
│  ✦ Spotify, Apple Music
│  ✦ TikTok, Instagram, Facebook, Twitter/X
│  ✦ Pinterest, MediaFire, MEGA, ModAPK
│  ✦ Búsqueda y descarga de imágenes
│
│  GACHA
│  ✦ Roll, claim y harem de personajes
│  ✦ Tienda, venta e intercambio de waifus
│  ✦ Proteger, regalar y robar personajes
│  ✦ Votar y ver el top global de personajes
│  ✦ Favoritos, listas por serie e información
│
│  ECONOMÍA RPG (Soul-Coins 🖤)
│  ✦ Saldo, banco, depósito y retiro
│  ✦ Casino, ruleta, coinflip, slots
│  ✦ Trabajar, crimen, minería, pesca, caza
│  ✦ Aventuras, mazmorras, cofres, curar salud
│  ✦ Robar y dar monedas
│  ✦ Recompensas diaria, semanal y mensual
│  ✦ Ranking económico del grupo
│
│  PERFIL
│  ✦ Ver y editar el perfil personal
│  ✦ Niveles, experiencia y leaderboard
│  ✦ Top 10 del grupo
│  ✦ Matrimonio y adopción
│  ✦ Foto de perfil, descripción, género
│  ✦ Fecha de cumpleaños y waifu favorita
│
│  GRUPOS · solo administradores
│  ✦ Hidetag y tagall (mención masiva)
│  ✦ Usuarios activos del grupo
│  ✦ Kick, add, mute, warn, ban
│  ✦ Promote, demote, kicknum por país
│  ✦ Antilink, modo admin, antiraid
│  ✦ Abrir y cerrar grupo
│  ✦ Bienvenida y despedida personalizadas
│  ✦ Información del grupo, cambio de nombre, foto y descripción
│  ✦ Prefijo propio por grupo
│  ✦ Restablecer enlace de invitación
│  ✦ Publicar el grupo en gruposwats.com (asistente guiado)
│
│  BOTS Y SOCKETS
│  ✦ Sub-bots con QR o código
│  ✦ Lista de bots e información de sockets
│  ✦ Cambio de banner, nombre y foto del bot
│  ✦ Cambio de moneda, bot primario y prefijo
│  ✦ Unirse, salir de grupos, self/public, reload
│  ✦ Restablecimiento total de la configuración por grupo
│
│  OWNER · solo creador
│  ✦ Ban, unban, exec, restart, update
│  ✦ Backup, savefiles, onlycc, tourl
│  ✦ Dar waifus y editar personajes del sistema
│  ✦ Autoadmin y gestión de grupos
│
╰─────────────────────────────────────────
```

</details>

---

## Créditos

| Rol | Encargado | Enlace |
|---|---|---|
| **Creadora original** | Arlette Xz | [Shiroko-Bot](https://github.com/Arlette-Xz/Shiroko-Bot/) |
| **Modificación y mantenimiento** | Pérez / Chuy | [Chuy-RoDev](https://github.com/Chuy-RoDev) |

---

<div align="center">

**Hecho con cuero negro y votos a Emroy**

*Base original por Arlette Xz. Modificado y mantenido por Pérez / Chuy.*

<img src="https://img.shields.io/badge/%C2%A1Un%20mensaje%2C%20una%20respuesta!-Principal%20%26%20Sub--Bots-ff69b4?style=flat-square"/>

</div>
