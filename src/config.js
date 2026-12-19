import { watchFile, unwatchFile } from "fs"
import chalk from "chalk"
import { fileURLToPath } from "url"
import fs from "fs"
import moment from "moment-timezone"
import { aplicar as aplicarPersonalidad } from "../lib/personalidad.js"

// ─────────────────────────────
//  SISTEMA DE FECHA Y HORA
// ─────────────────────────────
global.timezone = 'America/Bogota'
global.d = new Date(new Date().toLocaleString("en-US", {timeZone: global.timezone}))
global.locale = 'es'
global.dia = d.toLocaleDateString(locale, { weekday: 'long' })
global.fecha = d.toLocaleDateString('es', { day: 'numeric', month: 'numeric', year: 'numeric' })
global.mes = d.toLocaleDateString('es', { month: 'long' })
global.tiempo = d.toLocaleString('en-US', { hour: 'numeric', minute: 'numeric', second: 'numeric', hour12: true })

// ─────────────────────────────
//  SISTEMA DE SESIÓN DINÁMICA
// ─────────────────────────────
const sessionArgIndex = process.argv.indexOf('--session')
const sessionName = sessionArgIndex !== -1 ? process.argv[sessionArgIndex + 1] : "Principal"

global.sessions = `Sessions/${sessionName}`
global.databaseName = "database.json"

if (!fs.existsSync(`./${global.sessions}`)) {
    fs.mkdirSync(`./${global.sessions}`, { recursive: true })
}

// ─────────────────────────────
//  .ENV OPCIONAL (sin dependencias)
//  Lee clave=valor de ./.env. Si el archivo no existe o no define la clave,
//  cada dato usa su valor de fábrica de abajo → el bot NUNCA queda sin owners.
// ─────────────────────────────
const cargarEnv = (k) => {
    try {
        for (const l of fs.readFileSync('./.env', 'utf8').split('\n')) {
            const i = l.indexOf('=')
            if (i > 0 && l.slice(0, i).trim() === k) return l.slice(i + 1).trim().replace(/^["']|["']$/g, '')
        }
    } catch { }
    return null
}

// ─────────────────────────────
//  CONFIGURACIÓN PRINCIPAL
// ─────────────────────────────
global.botNumber = ""
// Los números de owner son datos personales: viven en .env (OWNER_NUMBERS,
// separados por coma). Abajo quedan solo como fallback de fábrica.
// 85882736517135 tenía 14 dígitos (nunca matcheaba un JID) → eliminado.
const ownersDeFabrica = [
  "584142921488",       // ← EL DUEÑO REAL: SIEMPRE PRIMERO (owner[0] recibe las notificaciones del sistema)
  "573237649689",
  "819095203873",
  "525656953441",
]
const ownersEnv = (cargarEnv('OWNER_NUMBERS') || '').split(',').map(s => s.trim()).filter(s => /^\d{8,15}$/.test(s))
global.owner = ownersEnv.length ? ownersEnv : ownersDeFabrica
// ── HELPERS DE OWNER (fuente única de verdad) ──
// global.owner contiene STRINGS, pero medio código los leía como arrays
// (owner[0][0], ([num]) => ...): con un string eso toma UN SOLO CARÁCTER y
// comparaba "5@s.whatsapp.net" — el owner quedaba invisible para los comandos
// de admin/owner. Además WhatsApp alterna el sender entre @s.whatsapp.net y
// @lid, y un @lid real NUNCA coincide con el número de teléfono. Todo chequeo
// de owners pasa por aquí:
const digitosDe = (v) => String(Array.isArray(v) ? v[0] : (v || '')).split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
global.digitosDe = digitosDe
global.ownerDigitos = (Array.isArray(global.owner) ? global.owner : [global.owner]).map(digitosDe).filter(Boolean)
global.lidMap = {} // jid "@lid" → jid "@s.whatsapp.net" (el dispatcher lo alimenta con participantPn)
global.esOwnerJid = (jid) => {
    const d = digitosDe(jid)
    if (d && global.ownerDigitos.includes(d)) return true
    const pn = global.lidMap[String(jid || '')]
    return !!pn && global.ownerDigitos.includes(digitosDe(pn))
}
// ── PARTICIPANTES DE GRUPO (pn↔lid) ──
// WhatsApp reporta los participantes de un grupo alternando entre
// @s.whatsapp.net y @lid SEGÚN el cliente; en varios grupos p.id llega solo
// en @lid. Comparar UN jid por participante contra el sender (o contra el
// user.jid del bot) dejaba a admin y al bot fuera de sus propios grupos:
// isAdmin/isBotAdmin daban false con el dueño y el bot siendo admins de
// verdad. Fuente única de verdad para userGroup/botGroup y los gates admin.
global.mismoJidDominio = (a, b) => {
    const pa = String(a || '').split('@'), pb = String(b || '').split('@')
    if (pa.length !== 2 || pb.length !== 2 || !pa[0] || !pb[0]) return false
    if (pa[1] !== pb[1]) return false // un @lid y un @s.whatsapp.net NUNCA son el mismo usuario sin mapa
    return pa[0].split(':')[0].replace(/[^0-9]/g, '') === pb[0].split(':')[0].replace(/[^0-9]/g, '')
}
global.normalizaParticipante = (p) => {
    let pn = '', lid = ''
    for (const v of [p?.jid, p?.id]) {
        const s = String(v || '')
        if (s.endsWith('@s.whatsapp.net') && !pn) pn = s
        else if (s.endsWith('@lid') && !lid) lid = s
    }
    if (String(p?.lid || '').endsWith('@lid') && !lid) lid = String(p.lid)
    if (!pn && !lid) pn = String(p?.jid || p?.id || '')
    return { id: pn || lid, jid: pn || lid, pn, lid, admin: p?.admin || null }
}
global.participanteMatchea = (u, jid) =>
    global.mismoJidDominio(u?.jid, jid) ||
    global.mismoJidDominio(u?.pn, jid) ||
    global.mismoJidDominio(u?.lid, jid) ||
    global.mismoJidDominio(u?.id, jid)
global.suittag = [cargarEnv('OWNER_SUITTAG') || "584142921488"]
global.prems = []
global.prefix = [":", "💙", "/"]
global.libreria = "Multi Device"
global.vs = "1.5"
global.languaje = 'Español'
global.nameqr = "Rory "
global.apikey = 'Arlette-Xz'
global.jadi = "Sessions/SubBot"
global.RoryMercurybot = true

// ─────────────────────────────
//  CONFIG DESCARGAS (fb/ig)
// ─────────────────────────────
// api.cobalt.tools ahora exige API key. Si consigues una (o self-hosteas cobalt
// con docker), ponla aquí y el comando .fb/.ig la usará como último fallback.
global.COBALT_API_KEY = ""
global.COBALT_API_URL = "" // ej. "http://127.0.0.1:9000/" si lo self-hosteas

// ─────────────────────────────
//  CONFIG INFORMACIÓN DEL BOT
// ─────────────────────────────
global.botname = "Rory Mercury"
global.textbot = "made by Arlette Xz"
global.dev = "© powered by Arlette Xz"
global.author = "© made by Arlette Xz"
global.etiqueta = "Arlette-Xz, Modeado por Pérez/Chuy"
global.currency = "Soul-Coins 🖤"

// Link del repositorio de este bot (el de la base original vive en creditos.js)
global.linkrepo = "https://github.com/Chuy-RoDev/GateRory-Mercury-Bot"

// ─────────────────────────────
//  IMÁGENES DEL BOT
// ─────────────────────────────
global.banner = fs.readFileSync('./src/assets/banner.jpg')
global.icono = fs.readFileSync('./src/assets/menu.jpg')
global.catalogo = fs.readFileSync('./src/assets/menu.jpg')
global.logo = fs.readFileSync('./src/RoryMercury.jpg')

// FIX: packsticker/packsticker2 se usaban en tools-sticker y downloads-pinterest pero
// nunca estaban definidos → stickers sin marca de agua. Definidos con la identidad del bot.
global.packsticker = global.botname || "Rory Mercury"
global.packsticker2 = global.etiqueta || "© made by Arlette Xz"

// ─────────────────────────────
//  CONFIG WELCOME
// ─────────────────────────────
global.welcomeConfig = {
    background: fs.readFileSync('./src/assets/welcome-bg.jpg'),
    defaultAvatar: fs.readFileSync('./src/assets/default-avatar.jpg'),
    apiBase: "https://api.siputzx.my.id/api/canvas",
    timeout: 8000
}

// ─────────────────────────────
//  REDES SOCIALES
// ─────────────────────────────
global.canalNombre = "✰ 𝗠𝗶𝗱𝗻𝗶𝗴𝗵𝘁 𝗦𝗼𝗰𝗶𝗲𝘁𝘆 - 𝗢𝗳𝗶𝗰𝗶𝗮𝗹 𝗖𝗵𝗮𝗻𝗻𝗲𝗹"
global.group = "https://chat.whatsapp.com/IvoOUwblfUhLPGTO4uN1z2"
global.channel = ""
global.github = "https://github.com/Chuy-RoDev/GateRory-Mercury-Bot"
global.gmail = "arlette.x7z@gmail.com"
global.ch = {
    ch1: "120363403176894973@newsletter"
}

// ─────────────────────────────
//  APIs
// ─────────────────────────────
global.APIs = {
    // Solo quedan las que responden en vivo (verificado 2026-12-19).
    // Muertas y eliminadas (NXDOMAIN, ninguna se usaba en código):
    // xyro, yupra, vreden, delirius, zenzxz, adonix.
    siputzx: { url: "https://api.siputzx.my.id", key: null },
    ephoto360: { url: "https://en.ephoto360.com", key: null }
}

// ─────────────────────────────
//  CONFIG FUNCIONES
// ─────────────────────────────
global.modes = {
    self: false,
    autoread: false,
    jadibotmd: true,
    welcome: false,
    detect: false,
    antilink: false,
    nsfw: false,
    economy: true,
    gacha: true,
    modoadmin: false
}

// ─────────────────────────────
//  MENSAJES DEL SISTEMA
// ─────────────────────────────
global.msg = {
    rowner: "ꕤ Este comando solo puede ser usado por los *creadores* del bot.",
    owner: "ꕤ Este comando solo puede ser utilizado por los *desarrolladores* del bot.",
    mods: "ꕤ Comando exclusivo para *moderadores*",
    premium: "ꕤ Solo usuarios *premium* puedes usar este comando.",
    group: "ꕤ Este comando solo funciona en *grupos*",
    private: "ꕤ Usa este comando en el chat *privado*",
    admin: "ꕤ Solo *administradores* del grupo",
    botAdmin: "ꕤ Necesito ser *administrador*",
    restrict: "ꕤ Esta característica está desactivada",
    aviso: "ꕤ *Bot desactivado*\n\n» Usa: *${usedPrefix}bot on*",
    mensaje: "ꕤ *Usuario baneado*\n\n» Razón: ${bannedReason}",
    intocable: "⚠️ **¡ALTO AHÍ!** No eres el/la novi@. Aléjate de/la patron/a o te aniquilo."
}

// Personalidad (Rory Mercury ↔ genérico): pisa global.msg con el pack activo.
// try/catch: un json corrupto nunca debe impedir el arranque del bot.
try { aplicarPersonalidad() } catch (e) { console.error('personalidad:', e) }

// ─────────────────────────────
//  CONTEXTOS Y CHANNELS (estáticos)
//  FIX (#32): esto vivía en main-allfake.js redefiniéndose en CADA mensaje —
//  un plugin que guardara la referencia del objeto se la veía vaciada a cada
//  rato. Los templates son estáticos: se definen UNA vez al arrancar.
// ─────────────────────────────
global.idchannel = global.ch.ch1
global.namechannel = global.canalNombre

global.rcanal = {}
global.rcanalw = {}
global.rcanalden2 = {}
global.rcanalx = {}
global.rcanalr = {}
global.rcanalden = {}
global.rcanaldev = {}

// ─────────────────────────────
//  CONFIGURACIÓN DE OPCIONES GLOBALES
// ─────────────────────────────
global.opts = {
    onlycc: false,
    self: false,
    autoread: false,
    pconly: false,
    gconly: false,
    swonly: false,
    queque: false
}

// ─────────────────────────────
//  HELPER: MONEDA POR GRUPO
// ─────────────────────────────
global.getUserCurrency = (chatId) => {
    return global.db.data?.chats?.[chatId]?.currency || global.currency
}

// ─────────────────────────────
//  ANTIBAN — PROTECCIÓN ANTI-DETECCIÓN / ANTI-BAN
// ─────────────────────────────
// lib/antiban.js lee esto al arrancar. Puedes tunear sin tocar código:
//  · enabled: false      → apaga toda la capa (no recomendado)
//  · cooldownLowMs       → cooldown normal entre comandos del mismo usuario (siempre bajo)
//  · cooldownMs          → cooldown al saturar (5+ comandos/min por usuario)
//  · maxPerMinute        → tope de comandos por minuto por usuario antes de castigo
//  · outboxMin/MaxMs     → espaciado de envíos en normal (~100ms)
//  · outboxSatMin/MaxMs  → espaciado de envíos en saturación (peak 350-900ms)
global.antibanCfg = {
    enabled: true,
    cooldownLowMs: 400,
    cooldownMs: 2500,
    escalateHits: 5,
    maxPerMinute: 8,
    outboxMinMs: 80,
    outboxMaxMs: 130,
    outboxSatMinMs: 350,
    outboxSatMaxMs: 900,
}

// ─────────────────────────────
//  SISTEMA DE ACTUALIZACIÓN
// ─────────────────────────────
let file = fileURLToPath(import.meta.url)
watchFile(file, () => {
    unwatchFile(file)
    console.log(chalk.blue("ꕤ config.js actualizado"))
    import(`${file}?update=${Date.now()}`)
})