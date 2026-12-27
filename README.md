<div align="center">

# Rory Mercury Bot

Un bot de WhatsApp inspirado en Rory Mercury, construido sobre la base de Shiroko-Bot y adaptado con sus propias funciones.

<img src="./src/RoryMercury.jpg" width="100%" alt="Rory Mercury Bot"/>

<br/>

<img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white"/>
<img src="https://img.shields.io/badge/Baileys-7%20MultiDevice-25D366?style=for-the-badge&logo=whatsapp&logoColor=white"/>
<img src="https://img.shields.io/badge/Plugins-148-blueviolet?style=for-the-badge"/>
<a href="https://github.com/Chuy-RoDev/GateRory-Mercury-Bot/actions/workflows/sintaxis.yml">
  <img src="https://img.shields.io/github/actions/workflow/status/Chuy-RoDev/GateRory-Mercury-Bot/sintaxis.yml?style=for-the-badge&label=CI%20Sintaxis"/>
</a>
<img src="https://img.shields.io/badge/Termux%20%26%20Cloud%20Shell-Compatible-4285F4?style=for-the-badge"/>

</div>

---

## Contenido

- [Sobre el proyecto](#sobre-el-proyecto)
- [Novedades](#novedades)
- [Sub-Bots](#sub-bots)
- [Comandos destacados](#comandos-destacados)
- [Protección antiban](#protección-antiban)
- [Antiraid](#antiraid)
- [Instalación](#instalación)
- [Configuración](#configuración)
- [Notas importantes](#notas-importantes)
- [Módulos](#módulos)
- [Créditos](#créditos)

---

## Sobre el proyecto

Rory Mercury Bot es un bot de WhatsApp escrito en Node.js con la librería Baileys (WhiskeySockets) versión 7. Tiene 148 plugins que exponen 547 nombres de comando, contando los alias, y funciona en Termux (Android), en Google Cloud Shell y en cualquier VPS Linux.

Este proyecto no tiene relación con WhatsApp ni con WhatsApp LLC.

<div align="center">
  <img src="./src/assets/rory-gif-1.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Novedades

- **Antiraid.** Si alguien recién llegado recibe admin, queda en vigilancia y el bot avisa a los admins. Si esa cuenta degrada a alguien, el bot también degrada a ambos. Más detalles en [Antiraid](#antiraid).
- **Sub-bots sin respuestas duplicadas.** `/setprimary` se ejecuta una sola vez por mensaje, y el sub-bot con primacía sigue respondiendo con su propio prefijo. Hay un caso pendiente documentado en [Sub-Bots](#sub-bots).
- **Instalación con un comando.** `bash instalar.sh` detecta si estás en Termux, Cloud Shell o un VPS, revisa que tengas Node 20 o superior, intenta instalar ffmpeg y ejecuta `npm install`.
- **Stickers con audio.** `/s`, `/sfull`, `/shd` y `/smax` crean stickers con sonido. Ajustan calidad, fps y resolución para que el sticker entre en 1 MB.
- **Protección.** Limitador por usuario, indicador de escritura, reconexión automática y aviso al owner cuando ocurre un error.
- **Revisión automática de sintaxis.** En cada push, un workflow revisa todos los archivos `.js`.

<div align="center">
  <img src="./src/assets/rory-gif-4.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Sub-Bots

Puedes convertir tu cuenta en un bot secundario asociado a la sesión principal. Regla general: un mensaje recibe una sola respuesta.

### Crear un sub-bot

| Comando | Qué hace |
|---|---|
| `/jadibot`, `/subbot`, `/serbot`, `/qr` | Vincula tu cuenta con un código QR (en beta). |
| `/code` | Vincula tu cuenta con un código de 8 dígitos. |
| `/infobot` | Muestra los sockets activos y su estado. |
| `/setprimary @bot` | Define qué bot atiende el grupo. |
| `/botresetall` | Restablece el nombre, el banner y la moneda del grupo a sus valores de fábrica. |

### ¿Quién responde?

| Mensaje en el grupo | Bot principal | Sub-bot |
|---|---|---|
| `/menu` (prefijo estándar) | Responde si tiene la primacía | No responde |
| `P/menu` (prefijo propio) | No responde | Responde |
| Foto o sticker sin texto | Responde solo si tiene la primacía | No responde |
| Foto con texto `P/sticker` | No responde | Responde |
| `/setprimary` | Responde una sola vez, quien tenga la primacía | No responde |

Los sub-bots usan como prefijo la inicial de su nombre o el nombre completo seguido de `/`, por ejemplo `P/menu` o `pedro/menu`. El bot principal acepta además los prefijos `/`, `:` y `🖤`.

> **Caso conocido.** Si el grupo no tiene bot primario y el bot principal no está en el grupo, nadie atiende los comandos con prefijo estándar, incluido `/setprimary`. Mientras se corrige, usa el prefijo del sub-bot, por ejemplo `p/setprimary @bot`.

El owner puede desactivar la creación de sub-bots con `/jadibotmd off`. El límite es de 50 sub-bots activos.

---

## Comandos destacados

| Comando | Qué hace |
|---|---|
| `/personalidad rory` · `/personalidad generico` | Cambia el tono del bot: habla como el personaje (`rory`) o como un asistente normal (`generico`). |
| `/s` · `/saudio` · `/sfull` · `/shd` · `/smax` | Crea stickers estándar, con audio o de alta calidad a partir de imágenes, stickers, URLs o videos. Los stickers con audio duran hasta 30 segundos. |
| `/ia` · `/chatgpt` | Consulta la IA integrada. La API gratuita permite una respuesta cada 45 segundos por IP, así que las consultas se ponen en cola. |
| `/update` · `/fix` · `/actualizar` · `/up` | Actualiza el bot desde GitHub, muestra los archivos cambiados y avisa si hay conflictos locales. Si corre con PM2, lo reinicia. |
| `/twitter` · `/x` | Descarga contenido de X (antes Twitter) con FxTwitter y vxtwitter de respaldo. Soporta video, foto y álbumes. |

---

## Protección antiban

El bot tiene una capa de protección que intenta que su comportamiento se parezca al de una persona y reduce el riesgo de baneo. Toda la lógica está en `lib/antiban.js` y no necesita dependencias extra.

| Protección | Cómo funciona |
|---|---|
| **Visto automático** | En grupos marca los mensajes como vistos, pero solo cuando llega un comando válido. |
| **Limitador de frecuencia** | Espera mínima de 0.4 s entre comandos. Con 5 o más comandos por minuto sube a 2.5 s. Con más de 8 por minuto aplica una penalización de 10 s. Owners y usuarios premium no tienen límite. (Pensado comando para removerlo) |
| **Ralentización en saturación** | Si un grupo recibe demasiados comandos, el bot espacia sus respuestas. (Pensado comando para removerlo.) |
| **Indicador de escritura** | Muestra que el bot está escribiendo antes de responder. |
| **Espaciado de envíos** | Envía cada 100 ms aproximadamente. En saturación, la pausa sube a entre 350 y 900 ms. (Pensado comando para configurar.) |
| **Espera ante fallos de conexión** | Si hay reconexiones seguidas, aumenta el tiempo entre intentos. Ante un código fatal (401, 403, 405, 440 o 411), o tras más de 5 reconexiones fallidas, espera 10 minutos. Al volver a conectar, avisa al owner la causa del fallo. |
| **Modo preservación** | Si la RAM o el lag crecen demasiado, reduce la velocidad de envío durante 5 minutos y avisa al owner. (Pensado comando para quitarlo) |
| **Cortacircuitos** | Si un plugin falla 5 veces en un minuto, se desactiva 2 minutos y se avisa al owner. |
| **Registro de errores** | Los errores se guardan en `src/json/plugin-errors.log`. |

Para desactivar toda la capa, pon `global.antibanCfg.enabled = false` en `src/config.js`.

### Cooldown por comando

Los comandos pesados, como descargas y álbumes, tienen su propio cooldown por comando y chat, definido en `lib/cooldown.js`. Por ejemplo, `r34` espera 45 segundos. Owners y usuarios premium no se limitan. Este cooldown es independiente de `lib/antiban.js`.

---

## Antiraid

Protege contra el ataque clásico de raid: alguien recién llegado recibe admin y empieza a degradar a los demás miembros.

- **Al entrar un miembro,** el bot guarda la hora de ingreso.
- **Si un admin da admin a alguien con menos de 24 horas en el grupo,** el nuevo admin queda en vigilancia y el bot avisa a los admins para que confirmen.
- **Si el admin vigilado degrada a alguien,** el bot degrada a ese admin y también a quien lo promovió, y avisa a los admins por si fue un falso positivo.

Solo el owner del bot puede activarlo con `/antiraid on`. Para cambiar la ventana usa `/antiraid on 12` (12 horas). Para ver el estado usa `/antiraid estado`.

No acusa a miembros que ya estaban en el grupo antes de activarlo, y no cuenta las acciones que el propio bot realiza con sus comandos. Si el bot no es admin, no puede degradar a nadie, pero sí avisa a los admins.

<div align="center">
  <img src="./src/assets/rory-gif-2.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Instalación

### Rápida (Termux, Cloud Shell o VPS)

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
bash instalar.sh
```

El script detecta tu entorno, revisa que tengas Node 20 o superior, intenta instalar ffmpeg si falta y ejecuta `npm install`. Para iniciar el bot después:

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

> Requiere npm 11 o superior. Con versiones anteriores los scripts se ejecutan solos y este paso no hace falta.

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

Reemplaza `TuNombre` por el nombre de tu sesión, por ejemplo `Principal`, `Rory` o `Chuy`.

### Reiniciar el bot o generar un nuevo código

| Situación | Comando |
|---|---|
| El bot se detuvo | `cd GateRory-Mercury-Bot && npm start` |
| Necesitas un QR o código nuevo | `cd GateRory-Mercury-Bot && rm -rf Sessions/Principal && npm start` |

<details>
<summary><b>Instalación en Google Cloud Shell</b></summary>

<br/>

```bash
git clone https://github.com/Chuy-RoDev/GateRory-Mercury-Bot && cd GateRory-Mercury-Bot
npm install
node index.js -- --session TuNombre
```

Reemplaza `TuNombre` por el nombre de tu sesión, por ejemplo `Tonaituh`, `Miku` o `Rory`.

Para mantenerlo activo con PM2:

```bash
npm i -g pm2 && pm2 start index.js -- --session TuNombre && pm2 save && pm2 logs
```

Cloud Shell cierra la sesión por inactividad. Con PM2, el bot sigue activo mientras la pestaña esté abierta.

</details>

<div align="center">
  <img src="./src/assets/rory-gif-5.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Configuración

Edita el archivo `src/config.js`:

| Variable | Descripción | Ejemplo |
|---|---|---|
| `global.owner` | Números de los owners con código de país | `["58XXXXXXXXXX"]` |
| `global.botname` | Nombre del bot | `"Rory Mercury"` |
| `global.prefix` | Prefijos aceptados | `["/", ":", "🖤"]` |
| `global.currency` | Moneda del sistema RPG | `"Soul-Coins 🖤"` |
| `global.modes.nsfw` | NSFW activo por defecto | `false` |
| `global.modes.gacha` | Gacha activo por defecto | `true` |
| `global.modes.economy` | Economía activa por defecto | `true` |
| `global.modes.welcome` | Bienvenida activa por defecto | `false` |
| `global.modes.antilink` | Antilink activo por defecto | `false` |

### Opcional: archivo `.env`

Si quieres sacar los números de los owners del código, copia `.env.example` a `.env` en la raíz del bot:

| Variable | Qué controla |
|---|---|
| `OWNER_NUMBERS` | Números de los owners separados por comas, sin el signo `+`. El primero es el dueño principal. |
| `OWNER_SUITTAG` | Número que responde al suittag. |

Si no existe `.env`, el bot usa los valores de `src/config.js`.

Los scripts de mantenimiento que no son parte del bot (`dedup.js`, `populate.js` y parches antiguos) están en `extras/`, con su propio `extras/README.md`.

---

## Notas importantes

- El bot responde en privados y en grupos. Los comandos de administración solo funcionan en grupos y solo los ejecutan admins.
- En privado, el owner puede usar todos los comandos. Los demás solo tienen los básicos: `menu`, `ping`, `qr` y `code`.
- Si el bot reacciona con ⏳, el limitador antiban está activo. Espera unos segundos. Owners y usuarios premium no tienen límite.
- Si el bot no responde a alguien, revisa si está activo el modo admin (`/onlyadmin`) o el modo solo creador (`/onlycc`). El bot avisa cuál modo está activo y con qué comando se apaga.
- Cloud Shell cierra la sesión por inactividad, pero la sesión queda en `Sessions/`.
- La base de datos es compartida entre sesiones: `src/database/database.json`.
- NSFW viene desactivado. Actívalo por grupo con `/nsfw enable` (solo admins) y desactívalo con `/nsfw disable`.
- Economía y gacha son independientes en cada grupo.
- Con sub-bots activos, cada mensaje recibe una sola respuesta. Si un grupo se queda en silencio después de `/setprimary`, revisa la sección de [Sub-Bots](#sub-bots).
- En Termux, los errores `Bad MAC` al iniciar son normales si vienes de Cloud Shell. Se van solos cuando los contactos interactúan con el bot.
- Si `ffmpeg` se pierde entre sesiones, el bot intenta reinstalarlo al iniciar.

<div align="center">
  <img src="./src/assets/rory-gif-3.gif" width="100%" alt="Rory Mercury"/>
</div>

---

## Módulos

<details>
<summary><b>Ver los módulos completos</b></summary>

```
RORY MERCURY BOT · MÓDULOS

INFO Y UTILIDADES
  Menú, ping, estado del sistema, créditos
  ChatGPT e IA integrada
  Stickers (imagen, video, GIF o URL)
  Traductor, calculadora, letras de canciones
  FakeWapp, fetch, speedtest, ssweb
  Subida de archivos a URL
  Visualización de imágenes viewonce, clonado de repos
  Información de IPs, números y usuarios LID

DIVERSIÓN
  Medidores, compatibilidad y ship entre usuarios
  8ball, impostor, top 10 aleatorio
  AFK, modo ausente, adivinanzas
  Imágenes para parejas y amigos

ANIME
  Reacciones animadas en mp4 (hug, kiss, slap, cry, dance...)
  Información de animes y waifus aleatorias

NSFW (requiere /nsfw enable, solo admins)
  Rule34 con etiquetas (imagen y video)
  Reacciones con video
  Descarga desde Xvideos

DESCARGAS
  YouTube (audio, video y búsqueda)
  Spotify, Apple Music
  TikTok, Instagram, Facebook, Twitter/X
  Pinterest, MediaFire, MEGA, ModAPK
  Búsqueda y descarga de imágenes

GACHA
  Roll, claim y harem de personajes
  Tienda, venta e intercambio de waifus
  Proteger, regalar y robar personajes
  Votar y ver el top global
  Favoritos, listas por serie e información

ECONOMÍA RPG (Soul-Coins 🖤)
  Saldo, banco, depósito y retiro
  Casino, ruleta, coinflip, slots
  Trabajar, crimen, minería, pesca, caza
  Aventuras, mazmorras, cofres, curar salud
  Robar y dar monedas
  Recompensas diaria, semanal y mensual
  Ranking económico del grupo

PERFIL
  Ver y editar el perfil personal
  Niveles, experiencia y leaderboard
  Top 10 del grupo
  Matrimonio y adopción
  Foto de perfil, descripción, género, cumpleaños, waifu favorita

GRUPOS (solo administradores)
  Hidetag y tagall (mención masiva)
  Usuarios activos del grupo
  Kick, add, warn
  Promote, demote, kicknum por país
  Antilink, modo admin, antiraid
  Abrir y cerrar grupo
  Bienvenida y despedida personalizadas
  Información, nombre, foto y descripción del grupo
  Prefijo propio por grupo
  Restablecer enlace de invitación
  Publicar el grupo en gruposwats.com

BOTS Y SOCKETS
  Sub-bots con QR o código
  Lista de bots e información de sockets
  Cambio de banner, nombre y foto del bot
  Cambio de moneda, bot primario y prefijo
  Unirse, salir de grupos, self/public, reload
  Restablecimiento de la configuración por grupo

OWNER (solo creador)
  Ban, unban, exec, restart, update
  Backup, savefiles, onlycc, tourl
  Dar waifus y editar personajes del sistema
  Autoadmin y gestión de grupos
```

</details>

---

## Créditos

| Rol | Encargado | Enlace |
|---|---|---|
| Base original | Arlette Xz | [Shiroko-Bot](https://github.com/Arlette-Xz/Shiroko-Bot/) |
| Modificación y mantenimiento | Pérez / Chuy | [Chuy-RoDev](https://github.com/Chuy-RoDev) |

---

<div align="center">

Base original por Arlette Xz. Modificado y mantenido por Pérez / Chuy.

</div>