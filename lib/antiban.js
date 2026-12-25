// ═══════════════════════════════════════════════════════════════════
// LIB/ANTIBAN.JS — Capa anti-detección y anti-ban de Rory Mercury
// ═══════════════════════════════════════════════════════════════════
// Objetivos:
//  1) HUMANIZAR: que WhatsApp no vea el patrón típico de un bot.
//     - Los envíos de texto pasan por "typing..." (composing) con duración
//       proporcional al largo del mensaje, como una persona escribiendo.
//     - Todos los envíos salen espaciados con jitter aleatorio (nunca ráfagas
//       idénticas ni respuesta instantánea al milisegundo).
//  2) PROTEGER DE BAN:
//     - Rate limit por usuario+chat (cooldown + tope por minuto) para que un
//       spammer no use al bot como cañón de mensajes.
//     - Watchdog de reconexión: si la sesión cae en bucle (o por código fatal
//       401/403/405/440/411), NO martilla los servidores de WhatsApp, aplica
//       backoff creciente y pausas largas. Reintentos agresivos con una sesión
//       baneada son la receta clásica para que el número se pierda del todo.
//     - Aviso al owner con la causa exacta cuando la sesión vuelve a abrir.
//  3) SOBRECARGA:
//     - Vigila memoria y lag del event loop, si hay presión, avisa al owner,
//       ensancha temporalmente el espaciado de envíos y registra el evento.
//  4) CIRCUIT BREAKER de plugins: un plugin que crashea repetidamente entra en
//     cuarentena temporal en vez de machacar el proceso con errores.
//
// Diseño: 0 dependencias nuevas (Termux y Cloud Shell safe), auto-arranque sin
// tocar main.js (se envuelven global.reloadHandler y conn.sendMessage), y todo
// desactivable con global.antibanCfg.enabled = false o por variable.
// ═══════════════════════════════════════════════════════════════════

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// ── Configuración (override posible desde config.js: global.antibanCfg) ──
const cfg = {
    enabled: true,
    // Rate limit por usuario (progresivo: bajo en normal, duro al saturar)
    cooldownLowMs: 400,      // cooldown normal — siempre bajo, respuesta rápida
    cooldownMs: 2500,        // cooldown cuando el usuario empieza a saturar
    escalateHits: 5,         // comandos/min a partir de los cuales se considera saturación
    maxPerMinute: 8,         // tope de comandos por minuto por usuario (luego castigo)
    burstPenaltyMs: 10000,   // cooldown de castigo al superar el tope
    satWindowMs: 60000,      // cuánto dura el "modo saturación" global tras una escalada
    // Humanización
    outboxMinMs: 80,         // espaciado normal de envíos (~100ms)
    outboxMaxMs: 130,
    outboxSatMinMs: 350,     // espaciado en saturación (vuelve al peak)
    outboxSatMaxMs: 900,
    markSeen: true,          // marcar visto (✓✓) solo a los comandos que llegan en grupos
    readSeenMinMs: 300,      // pausa humana antes de marcar leído
    readSeenMaxMs: 1200,
    typingMinMs: 600,        // typing mínimo (aunque el texto sea corto)
    typingMaxMs: 2600,       // typing máximo
    typingPerCharMs: 26,     // ms por carácter de "escritura"
    // Watchdog de conexión
    backoffStepsMs: [1500, 3000, 6000, 12000, 30000, 60000],
    fatalWaitMs: 600000,     // 10 min tras código fatal (401/403/405/440/411)
    maxRetriesBeforeLongWait: 5,
    // Sobrecarga — calibrada para Termux (el bot del owner corre AHÍ):
    //  · heapWarnMB: 54-60MB de heap son un Node SANO en un teléfono; alarmar
    //    ahí disparaba "Sobrecarga detectada" todo el día por nada (Termux
    //    puede dar hasta ~500MB-1GB). Solo un heap ENORME es problema real.
    //  · loopLagWarnMs: 2.5s de lag del timer es NORMAL en Termux (CPU
    //    compartida, throttling del sistema). El lag solo cuenta si viene
    //    ACOMPAÑADO de presión de memoria — solo no, no prueba nada.
    //  · El aviso sale UNA vez al día por causa (no cada hora).
    heapWarnMB: 900,
    loopLagWarnMs: 15000,
    lagSinRamNoAlarma: true,
    // Circuit breaker de plugins
    pluginErrWindowMs: 60000,
    pluginErrMax: 5,
    pluginQuarantineMs: 120000,
    ...(global.antibanCfg || {}),
}

const FATAL_CODES = new Set([401, 403, 405, 440, 411])
const STATE_FILE = path.join(__dirname, '..', 'src', 'json', 'antiban-state.json')

// ── Utilidades ───────────────────────────────────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms))
const jitter = (min, max) => Math.floor(min + Math.random() * Math.max(1, max - min))
const num = (v, d) => (typeof v === 'number' && !isNaN(v) && v >= 0) ? v : d

const state = {
    // reconexiones
    lastOpenAt: 0,
    failedReconnects: 0,
    lastCloseCode: 0,
    lastCloseAt: 0,
    lastCloseReason: '',
    notifiedOwnerAbout: '',   // dedupe de avisos
    // sobrecarga
    preservedUntil: 0,
    lastLoadWarnAt: 0,
    // saturación (alguien machacando comandos)
    saturatedUntil: 0,
    // breaker de plugins
    pluginErrors: new Map(),  // name -> [{t}]
    quarantined: new Map(),   // name -> untilTs
}

function persistState() {
    try {
        fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
        fs.writeFileSync(STATE_FILE, JSON.stringify({
            lastCloseCode: state.lastCloseCode,
            lastCloseAt: state.lastCloseAt,
            lastCloseReason: state.lastCloseReason,
            failedReconnects: state.failedReconnects,
            savedAt: new Date().toISOString(),
        }, null, 2))
    } catch { /* sin disco: seguimos igual */ }
}

function loadPersisted() {
    try {
        if (fs.existsSync(STATE_FILE)) {
            const d = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'))
            if (d && typeof d === 'object') {
                state.lastCloseCode = d.lastCloseCode | 0
                state.lastCloseAt = d.lastCloseAt | 0
                state.lastCloseReason = String(d.lastCloseReason || '')
                state.failedReconnects = d.failedReconnects | 0
            }
        }
    } catch { }
}
loadPersisted()

// ── 1) RATE LIMITER por usuario+chat (progresivo) ────────────────────
const lastCmd = new Map()   // key -> {t, hits, windowStart}
setInterval(() => { // limpieza anti-fuga de memoria
    const cutoff = Date.now() - 120000
    for (const [k, v] of lastCmd) if (v.t < cutoff) lastCmd.delete(k)
}, 120000).unref?.()

function saturate(ms) {
    // modo saturación global: mientras esté activo, los envíos vuelven al peak
    state.saturatedUntil = Math.max(state.saturatedUntil, Date.now() + (ms || num(cfg.satWindowMs, 60000)))
}

function checkCommand(m, ctx = {}) {
    if (!cfg.enabled) return { ok: true }
    // owners y premium nunca limitados (confianza y soporte operativo)
    if (ctx.isROwner || ctx.isPrems) return { ok: true }
    const key = `${m.chat || ''}|${m.sender || ''}`
    const now = Date.now()
    let e = lastCmd.get(key)
    if (!e) { e = { t: 0, hits: 0, windowStart: now }; lastCmd.set(key, e) }
    if (now - e.windowStart > 60000) { e.windowStart = now; e.hits = 0 }
    e.hits++
    const since = now - e.t
    if (e.hits > num(cfg.maxPerMinute, 8)) {
        e.t = now + num(cfg.burstPenaltyMs, 10000) - num(cfg.cooldownMs, 2500)
        saturate()
        return { ok: false, reason: 'burst', retryAfterMs: num(cfg.burstPenaltyMs, 10000) }
    }
    // cooldown progresivo: bajo siempre; al saturar (5+ comandos/min) vuelve a 2.5s
    const saturating = e.hits >= num(cfg.escalateHits, 5)
    const need = saturating ? num(cfg.cooldownMs, 2500) : num(cfg.cooldownLowMs, 400)
    if (since < need) {
        if (saturating) saturate()
        return { ok: false, reason: saturating ? 'saturated' : 'cooldown', retryAfterMs: need - since }
    }
    e.t = now
    return { ok: true }
}

// ── 2) OUTBOX humanizada (espaciado global de envíos) ────────────────
let outboxTail = Promise.resolve()
// espaciado según el momento: ~100ms en normal, 350-900ms en saturación o sobrecarga
function outboxWait() {
    const sat = state.saturatedUntil > Date.now() || state.preservedUntil > Date.now()
    return sat
        ? jitter(num(cfg.outboxSatMinMs, 350), num(cfg.outboxSatMaxMs, 900) + 1)
        : jitter(num(cfg.outboxMinMs, 80), num(cfg.outboxMaxMs, 130) + 1)
}
function outboxSlot(minMs, maxMs) {
    const wait = (minMs != null || maxMs != null)
        ? jitter(num(minMs, cfg.outboxMinMs), num(maxMs, cfg.outboxMaxMs) + 1)
        : outboxWait()
    // en modo preservación los envíos se duplican de espacio
    const run = outboxTail.then(() => sleep(state.preservedUntil > Date.now() ? wait * 2 : wait))
    // la cola nunca se rompe: si un envío falla, el slot igual se completa
    outboxTail = run.catch(() => { })
    return run
}

// hueco de envío para el handler (mismo criterio que el outbox)
function sendGap() {
    return sleep(outboxWait())
}

// ── 3) TYPING humano antes de enviar texto ───────────────────────────
const typingUntil = new Map() // chat -> ts hasta el que ya estamos "escribiendo"
async function humanTyping(conn, chat, text) {
    if (!cfg.enabled || !conn || typeof conn.sendPresenceUpdate !== 'function') return
    if (typeof chat !== 'string' || chat.endsWith('@newsletter') || chat === 'status@broadcast') return
    const len = Math.min(String(text || '').length, 4000)
    let dur = num(cfg.typingPerCharMs, 26) * len
    dur = Math.max(num(cfg.typingMinMs, 600), Math.min(num(cfg.typingMaxMs, 2600), dur))
    const now = Date.now()
    if ((typingUntil.get(chat) || 0) > now) { // ya estamos escribiendo para este chat
        const rest = typingUntil.get(chat) - now
        typingUntil.set(chat, Date.now() + rest + jitter(100, 400))
        await sleep(Math.min(rest, 3000))
        return
    }
    typingUntil.set(chat, now + dur)
    try {
        await conn.sendPresenceUpdate('composing', chat)
        await sleep(dur)
        await conn.sendPresenceUpdate('paused', chat)
    } catch { /* si el presence falla, el envío sigue normal */ }
}

// ── 4) WRAP del socket: un solo punto por donde sale TODO ────────────
function wrapSocket(conn) {
    if (!cfg.enabled || !conn || conn.__antibanWrapped) return conn
    const origSend = conn.sendMessage?.bind(conn)
    if (typeof origSend !== 'function') return conn

    conn.sendMessage = async function antibanSend(jid, content, options) {
        // reacciones, borrados y ediciones: pasan casi al instante con jitter corto
        if (content && (content.react || content.delete)) {
            await sleep(jitter(60, 250))
            return origSend(jid, content, options)
        }
        // texto normal: typing humano + slot de espaciado
        if (typeof content?.text === 'string' && content.text) {
            await humanTyping(this, jid, content.text)
            await outboxSlot()
            return origSend(jid, content, options)
        }
        // media/otros: solo espaciado (el upload ya tarda lo suyo)
        await outboxSlot()
        return origSend(jid, content, options)
    }
    conn.__antibanWrapped = true
    return conn
}

// ── 4b) VISTO automático: SOLO comandos en GRUPOS que el bot va a atender ──
// Nada de marcar visto a todo: el handler llama markSeen() cuando ya identificó
// un comando con plugin que ejecutar. markSeen filtra: solo grupos.
async function markSeen(conn, m) {
    if (!cfg.enabled || !cfg.markSeen || !conn || !m?.key) return
    const k = m.key
    if (k.fromMe) return
    const jid = String(k.remoteJid || '')
    // SOLO grupos: nada de privados, estados ni canales — el visto en grupos
    // funciona siempre y evita el baneo (regla del dueño: SOLO VISTO A COMANDOS)
    if (!jid.endsWith('@g.us')) return
    const run = (async () => {
        // pausa humana de "lectura" antes del ✓✓
        await sleep(jitter(num(cfg.readSeenMinMs, 300), num(cfg.readSeenMaxMs, 1200) + 1))
        if (typeof conn.readMessages === 'function') await conn.readMessages([k])
        else if (typeof conn.sendReadReceipt === 'function') {
            await conn.sendReadReceipt(jid, k.participant || conn.user?.jid, [k.id])
        }
    })()
    // corre en paralelo con la respuesta: si el visto falla, no afecta nada
    run.catch(() => { })
    return run
}

// ── 5) WATCHDOG de conexión: reconexión inteligente sin martillear ───
function installWatchdog(conn) {
    if (!conn || conn.__antibanWd) return
    conn.__antibanWd = true
    conn.ev?.on?.('connection.update', async (u) => {
        try {
            const { connection, lastDisconnect } = u || {}
            const code = lastDisconnect?.error?.output?.statusCode
                || lastDisconnect?.error?.output?.payload?.statusCode || 0
            if (connection === 'open') {
                state.lastOpenAt = Date.now()
                state.failedReconnects = 0
                if (state.lastCloseCode && FATAL_CODES.has(state.lastCloseCode)) {
                    await notifyOwner(conn,
                        `⚠️ *Sesión reestablecida tras cierre crítico*\n\n` +
                        `» Código: ${state.lastCloseCode}\n` +
                        `» Causa: ${state.lastCloseReason || 'desconocida'}\n` +
                        `» Hora: ${new Date(state.lastCloseAt).toLocaleString()}\n\n` +
                        (state.lastCloseCode === 403
                            ? `🚨 403 suele indicar que WhatsApp *limitó o baneó* el número. Revisa tu correo y wa.me/support antes de reusar este número.\n`
                            : `🛡️ El bot ya NO reconecta en bucle con sesiones muertas (evita baneos).\n`) +
                        `\n_Protector anti-ban activo._`)
                    state.lastCloseCode = 0
                    persistState()
                }
            } else if (connection === 'close') {
                state.lastCloseCode = code || state.lastCloseCode
                state.lastCloseAt = Date.now()
                state.lastCloseReason = lastDisconnect?.error?.message || String(lastDisconnect?.error || '').slice(0, 120)
                persistState()
                console.error(`[ANTIBAN] Cierre de sesión (código ${code || '?'}) — ${state.lastCloseReason}`)
            }
        } catch { /* el watchdog jamás debe tumbar la conexión */ }
    })
}

let reloadWrapped = false
function wrapReloadHandler() {
    if (reloadWrapped || typeof global.reloadHandler !== 'function') return
    const orig = global.reloadHandler
    reloadWrapped = true
    global.reloadHandler = async function antibanReload(restatConn) {
        // solo aplicamos política en reconexiones tras un cierre de sesión
        if (restatConn && cfg.enabled && state.lastOpenAt && Date.now() - state.lastOpenAt > 1500) {
            const fatal = FATAL_CODES.has(state.lastCloseCode) && Date.now() - state.lastCloseAt < 3600000
            state.failedReconnects++
            let wait
            if (fatal) {
                wait = num(cfg.fatalWaitMs, 600000)
                console.error(`[ANTIBAN] Código fatal ${state.lastCloseCode}: esperando ${(wait / 60000).toFixed(0)} min antes de reintentar (no martillar servidores con sesión posiblemente baneada).`)
            } else if (state.failedReconnects > num(cfg.maxRetriesBeforeLongWait, 5)) {
                wait = num(cfg.fatalWaitMs, 600000)
                console.error(`[ANTIBAN] ${state.failedReconnects} reconexiones fallidas seguidas: pausa larga de ${(wait / 60000).toFixed(0)} min.`)
            } else {
                const steps = cfg.backoffStepsMs
                wait = steps[Math.min(state.failedReconnects - 1, steps.length - 1)] || 60000
            }
            if (wait > 0) await sleep(wait)
        }
        const r = await orig.call(this, restatConn)
        try {
            installWatchdog(global.conn)
        } catch { }
        return r
    }
}

// ── 6) Aviso al owner (una vez por causa) ────────────────────────────
// El aviso va al DUEÑO REAL (global.suittag) y solo por defecto a
// global.owner[0]: antes el PRIMER número de la lista recibía TODAS las
// notificaciones del sistema (plugin-error, anti-ban, cuarentenas) aunque no
// fuera el dueño — así le llegaban avisos a un tercero (incidente ArlettexZ).
async function notifyOwner(conn, text) {
    try {
        const preferido = Array.isArray(global.suittag) ? global.suittag[0] : global.suittag
        const digits = String(preferido || global.owner?.[0] || '').replace(/[^0-9]/g, '')
        const ownerJid = digits + '@s.whatsapp.net'
        if (ownerJid === '@s.whatsapp.net') return
        const sig = text.slice(0, 60)
        if (state.notifiedOwnerAbout === sig && Date.now() - state.lastOpenAt < 3600000) return
        state.notifiedOwnerAbout = sig
        await conn.sendMessage(ownerJid, { text })
    } catch (e) {
        console.error('[ANTIBAN] No pude avisar al owner:', e?.message || e)
    }
}

// ── 7) Vigilante de sobrecarga (memoria + event loop) ────────────────
// FIX (bug del owner en Termux): el vigilante saltaba con heap de 54-60MB y
// lag de 2.6-7s — cifras NORMALES de Node en un teléfono (Termux rara vez
// alarmaría por RAM antes de ~500MB, y el timer de 5s se atrasa segundos con
// solo que Android thrushee la CPU). Eso activaba el modo preservación TODO
// el día y el bot respondía lento por protección fantasma.
// Reglas nuevas:
//  1) La RAM sola alarmaría con heap ENORME (900MB) — presión real, no un
//     bot sano en un teléfono.
//  2) El lag SOLO ya NO alarma (lagSinRamNoAlarma): en Termux el event loop
//     se atrasa por cosas del sistema que no podemos ni debemos "proteger".
//     Solo cuenta cuando VIENE con presión de memoria de verdad (>70% del
//     heap configurado) — el patrón real de una fuga comiéndose el proceso.
//  3) El lag se mide con mediana de 3 muestras: un spike único de Android
//     (GC, throttling) ya no dispara nada.
//  4) Aviso al owner máximo 1 vez al día por causa (era 1/hora — con el
//     falso positivo le llegaba a cada rato).
function startLoadWatchdog() {
    let last = Date.now()
    let lagSamples = []
    let lastWarnDia = { ram: '', lag: '' } // YYYY-MM-DD por causa
    setInterval(() => {
        try {
            const now = Date.now()
            const lag = now - last - 5000
            last = now
            const heapMB = (process.memoryUsage().heapUsed / 1048576) | 0
            // mediana de 3 muestras de lag: un spike aislado no cuenta
            lagSamples.push(Math.max(0, lag))
            if (lagSamples.length > 3) lagSamples.shift()
            const lagMediana = [...lagSamples].sort((a, b) => a - b)[Math.floor(lagSamples.length / 2)]
            const ramPresion = heapMB > num(cfg.heapWarnMB, 900)
            const lagConRam = !cfg.lagSinRamNoAlarma
                ? lagMediana > num(cfg.loopLagWarnMs, 15000)
                : lagMediana > num(cfg.loopLagWarnMs, 15000) && heapMB > 0.7 * num(cfg.heapWarnMB, 900)
            const over = ramPresion || lagConRam
            if (over) {
                state.preservedUntil = Date.now() + 5 * 60000 // modo preservación: envíos más espaciados 5 min
                const hoy = new Date().toISOString().slice(0, 10)
                const causa = ramPresion ? 'ram' : 'lag'
                if (lastWarnDia[causa] !== hoy) { // aviso máx 1/día por causa
                    lastWarnDia[causa] = hoy
                    console.warn(`[ANTIBAN] SOBRECARGA (${causa}): heap ${heapMB}MB, lag mediana ${lagMediana}ms — espaciando envíos 5 min.`)
                    const conn = global.conn
                    if (conn?.user) notifyOwner(conn,
                        `🩺 *Sobrecarga real detectada*\n\n» RAM: ${heapMB} MB\n» Lag: ${Math.round(lagMediana)} ms\n\n🛡️ Activé modo preservación: envíos más espaciados durante 5 min. Si se repite mucho, revisa plugins que descargan archivos grandes.`)
                }
            } else if (state.preservedUntil > Date.now() && heapMB < 0.5 * num(cfg.heapWarnMB, 900)) {
                // se recuperó antes de los 5 min: salir de preservación ya
                state.preservedUntil = 0
            }
        } catch { }
    }, 5000).unref?.()
}

// ── 8) Circuit breaker de plugins ────────────────────────────────────
function reportCommandResult(name, err) {
    if (!err) return
    const now = Date.now()
    let arr = state.pluginErrors.get(name) || []
    arr = arr.filter(t => now - t < num(cfg.pluginErrWindowMs, 60000))
    arr.push(now)
    state.pluginErrors.set(name, arr)
    if (arr.length >= num(cfg.pluginErrMax, 5)) {
        state.quarantined.set(name, now + num(cfg.pluginQuarantineMs, 120000))
        state.pluginErrors.set(name, [])
        console.error(`[ANTIBAN] Plugin "${name}" en CUARENTENA ${num(cfg.pluginQuarantineMs, 120000) / 1000}s: ${arr.length} errores seguidos.`)
        const conn = global.conn
        if (conn?.user) notifyOwner(conn, `🔒 *Plugin en cuarentena*\n\n» Plugin: ${name}\n» Errores: ${arr.length} en ${num(cfg.pluginErrWindowMs, 60000) / 1000}s\n\n🛡️ Lo desactivé temporalmente para proteger el bot. Revisa su código si el problema persiste.`)
    }
}
function isQuarantined(name) {
    const until = state.quarantined.get(name) || 0
    if (until > Date.now()) return true
    if (until) state.quarantined.delete(name)
    return false
}

// ── Arranque autocontenido (sin tocar main.js) ───────────────────────
function start() {
    if (global.__antibanStarted) return
    global.__antibanStarted = true
    if (!cfg.enabled) {
        console.log('[ANTIBAN] desactivado por configuración')
        return
    }
    startLoadWatchdog()
    // envolver reloadHandler en cuanto exista (main.js lo define)
    if (typeof global.reloadHandler === 'function') wrapReloadHandler()
    else {
        const iv = setInterval(() => {
            if (typeof global.reloadHandler === 'function') {
                clearInterval(iv)
                wrapReloadHandler()
            }
        }, 300)
        iv.unref?.()
    }
    console.log('[ANTIBAN] Protector anti-ban activo: typing humano, espaciado de envíos, rate limit, watchdog de reconexión y breaker de plugins.')
}

const api = {
    cfg,
    state,
    checkCommand,
    wrapSocket,
    humanTyping,
    sendGap,
    saturate,
    markSeen,
    reportCommandResult,
    isQuarantined,
    notifyOwner,
    installWatchdog,
    start,
    // helpers de test
    __reset: () => { lastCmd.clear(); state.pluginErrors.clear(); state.quarantined.clear(); state.failedReconnects = 0; state.lastOpenAt = 0; state.saturatedUntil = 0 },
}
global.__antiban = api
start()

export default api
export { checkCommand, wrapSocket, humanTyping, sendGap, saturate, markSeen, reportCommandResult, isQuarantined, notifyOwner, installWatchdog, cfg }
