import {
    useMultiFileAuthState,
    DisconnectReason,
    makeCacheableSignalKeyStore,
    fetchLatestBaileysVersion
} from "@whiskeysockets/baileys"
import qrcode from "qrcode"
import NodeCache from "node-cache"
import fs from "fs"
import path from "path"
import pino from 'pino'
import chalk from 'chalk'
import { makeWASocket } from '../../lib/simple.js'
import { crearAntiraidHandler } from '../../lib/antiraid.js'
import { fileURLToPath } from 'url'
import { Boom } from '@hapi/boom'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

if (!Array.isArray(global.conns)) global.conns = []
if (!global.isSent) global.isSent = {}

const JADI_FOLDER = global.jadi || 'jadibts'

const rtxQR = `✿ \`Vincula tu cuenta usando el código QR.\`
[ ✰ ] *Instrucciones:*
1 » Abre WhatsApp en tu dispositivo
2 » Ve a *Dispositivos vinculados*
3 » Toca en *Vincular un dispositivo*
4 » Escanea este código QR
> *Nota:* Este código expira en 30 segundos.`

const rtxCode = `✿ \`Vincula tu cuenta usando el código de 8 dígitos.\`
[ ✰ ] *Instrucciones:*
1 » Ve a *Dispositivos vinculados* en tu WhatsApp
2 » Toca en *Vincular un dispositivo*
3 » Selecciona *Vincular con el número de teléfono*
4 » Ingresa el código enviado a continuación`

function msToTime(duration) {
    const seconds = Math.floor((duration / 1000) % 60)
    const minutes = Math.floor((duration / (1000 * 60)) % 60)
    return `${minutes}m y ${seconds}s`
}

// Resuelve el número REAL del remitente (solo dígitos) para el pareo.
// FIX (bug del owner del /code): antes, en un chat privado el groupMetadata
// fallaba y se devolvía el JID @lid crudo; con 15-16 dígitos el flujo caía a un
// NÚMERO HARDCODED — el código se pedía para otra línea y el teléfono del
// usuario decía "no se pudo vincular". Ahora: si el número real no se puede
// resolver se devuelve '' y el usuario manda /code <su número>.
async function resolverNumeroReal(conn, chat, sender) {
    if (!sender) return ''
    if (!sender.includes('@lid')) return sender.split('@')[0].replace(/[^0-9]/g, '')
    try {
        const lidKey = sender.split('@')[0]
        const jid = global.lidResolver?.getUserInfo?.(lidKey)?.jid
        if (jid && jid.endsWith('@s.whatsapp.net')) return jid.split('@')[0].replace(/[^0-9]/g, '')
    } catch { }
    try {
        const meta = await conn.groupMetadata(chat).catch(() => null)
        if (meta) {
            const p = meta.participants.find(x => x.lid === sender || x.lid?.split('@')[0] === sender.split('@')[0])
            if (p?.id && p.id.endsWith('@s.whatsapp.net')) return p.id.split('@')[0].replace(/[^0-9]/g, '')
        }
    } catch { }
    return ''
}

// teléfono real: 8 a 15 dígitos (E.164 sin el +)
const esTelefonoValido = (n) => /^[0-9]{8,15}$/.test(n || '')

// ── FIX (bug REAL de Baileys 7.1.0, corregido oficialmente en dic 2026 — PR
// WhiskeySockets/Baileys#3129): al pedir el código de 8 dígitos, Baileys manda
// companion_platform_display = "Chrome (Ubuntu)" (browser tal cual) y WhatsApp
// ahora responde BAD-REQUEST a ese pareo: el código sale, se ve bonito… y el
// teléfono dice "no se pudo vincular" al meterlo. El fix oficial: en el IQ del
// pareo solo se aceptan Chrome/Edge/Firefox/IE/Opera/Safari como navegador y
// 'Mac OS'/'Windows'/'Ubuntu' como SO. Bajamos el socket del sub-bot con
// browser ['Mac OS', 'Chrome'] — el mismo que el fix oficial usa de respaldo
// y que su autor confirmó que SÍ vincula. El nombre del dispositivo vinculado
// se mantiene por fuera (sock.user.name lo reporta WhatsApp, no el browser).

// FIX (bug del owner del /code): cuando requestPairingCode fallaba (red del server,
// WhatsApp rechazando el websocket — el clásico "conexión rechazada"), el catch solo
// logueaba a consola y reseteaba flags: el usuario se quedaba ESPERANDO un código que
// nunca llegaba, sin aviso. Ahora se reintenta 3 veces (el pareo a 2.5s de abrir el
// socket suele chocar con el handshake a medio terminar) y si ni así, se le dice AL
// CHAT qué pasó y cómo reintentar. pausaMs es inyectable para el test.
export async function pedirPareoConReintentos(sock, userId, ctx = {}) {
    const { m, conn, usedPrefix = '.', pausaMs = 4000, intentosMax = 3 } = ctx
    let ultimoError = null
    for (let intento = 1; intento <= intentosMax; intento++) {
        try {
            let code = await sock.requestPairingCode(userId)
            code = code?.match(/.{1,4}/g)?.join('-') || code
            global.isSent[userId] = true
            if (conn?.sendMessage && m?.chat) {
                await conn.sendMessage(m.chat, { text: rtxCode }, { quoted: m })
                await conn.sendMessage(m.chat, { text: `*${code}*` }, { quoted: m })
            }
            return { ok: true, code }
        } catch (e) {
            ultimoError = e
            console.error(chalk.red(`[ SUB-BOT ERROR ] Intento ${intento}/${intentosMax} de Pairing Code falló (+${userId}):`), e?.message || e)
            if (intento < intentosMax) await new Promise(r => setTimeout(r, pausaMs))
        }
    }
    global.isSent[userId] = false
    if (conn?.sendMessage && m?.chat) {
        await conn.sendMessage(m.chat, {
            text: `⚠️ *No pude generar el código de vinculación* — WhatsApp rechazó la conexión tras ${intentosMax} intentos (${String(ultimoError?.message || ultimoError || 'error desconocido').split('\n')[0]}).\n> Suele ser la red del servidor: vuelve a mandar *${usedPrefix}code* en un minuto.`
        }, { quoted: m }).catch(() => { })
    }
    return { ok: false }
}

// Aviso de "conexión rechazada/cerrada antes del pareo" — máximo 1 vez por 90s por
// usuario para no spamear en la cadena de reconexiones.
export async function avisoCierrePareo(userId, ctx = {}) {
    const { m, conn, usedPrefix = '.', statusCode, ventanaMs = 90000 } = ctx
    global.avisoCierrePareo = global.avisoCierrePareo || {}
    const ahora = Date.now()
    if (ahora - (global.avisoCierrePareo[userId] || 0) < ventanaMs) return false
    global.avisoCierrePareo[userId] = ahora
    try {
        if (conn?.sendMessage && m?.chat) {
            await conn.sendMessage(m.chat, {
                text: `⚠️ La conexión con WhatsApp se *rechazó o cerró* antes de completar el pareo (código ${statusCode ?? '?'}).\n> Vuelve a mandar *${usedPrefix}code* en un minuto para generar un código nuevo.`
            }, { quoted: m })
            return true
        }
    } catch (e) {
        console.error(chalk.red('[ SUB-BOT ERROR ] No pude avisar el cierre del pareo:'), e?.message || e)
    }
    return false
}

function cleanInactiveSessions() {
    // FIX: antes se resolvía contra el cwd del proceso; si el bot no arrancaba desde la
    // raíz del repo, limpiaba (y creaba) sesiones en otro árbol. Ahora usa la ruta global.
    const sessionPath = path.resolve(global.rutaJadiBot || global.jadi || './jadibts/')
    if (!fs.existsSync(sessionPath)) return

    try {
        const files = fs.readdirSync(sessionPath)
        const now = Date.now()
        const threeDays = 3 * 24 * 60 * 60 * 1000

        files.forEach(file => {
            const filePath = path.join(sessionPath, file)
            const credsFile = path.join(filePath, 'creds.json')
            const targetPath = fs.existsSync(credsFile) ? credsFile : filePath

            try {
                const stats = fs.statSync(targetPath)
                if (now - stats.mtimeMs > threeDays) {
                    fs.rmSync(filePath, { recursive: true, force: true })
                    const daysAgo = Math.floor((now - stats.mtimeMs) / (24 * 60 * 60 * 1000))
                    console.log(chalk.yellow(`[ SUB-BOT ] Sesión inactiva eliminada: ${file} (${daysAgo} días)`))
                }
            } catch (err) {
                console.error(chalk.red(`[ SUB-BOT ERROR ] Error limpiando ${file}:`), err.message)
            }
        })
    } catch (err) {
        console.error(chalk.red('[ SUB-BOT ERROR ] Error en limpieza de sesiones:'), err)
    }
}

export async function roryJadiBot(options) {
    const { pathSubBot, pathRoryJadiBot, m, conn, args, usedPrefix, command, fromCommand } = options
    const sessionPath = pathSubBot || pathRoryJadiBot || options.pathRoryJadiBot
    const mcode = command === 'code' || (args && args.includes('--code'))

    // FIX (bug del owner): el userId sale del nombre de la carpeta de la sesión —
    // el handler garantiza que es un teléfono válido o una sesión existente.
    // NUNCA se inventa un número (el hardcoded de aquí abajo era la causa del
    // "les dice que no": el código se pedía para otra línea).
    const userId = path.basename(sessionPath || '')

    const existingIdx = global.conns.findIndex(c => c?.subId === userId)
    if (existingIdx !== -1) {
        try {
            global.conns[existingIdx]?.sock?.ws?.close()
        } catch {}
        global.conns.splice(existingIdx, 1)
    }

    let { state, saveCreds } = await useMultiFileAuthState(sessionPath)
    // FIX (bug del owner): una sesión vieja YA REGISTRADA no recibe qr ni puede
    // generar código nuevo — el /code se quedaba callado o pareaba mal. En modo
    // código se limpia y se arranca de cero.
    // PERO solo cuando la llamada viene del COMANDO (fromCommand): tras un
    // pareo EXITOSO WhatsApp pide reiniciar (cierre 515) y esta misma función
    // se re-invoca con command:'code' por la reconexión — borrar ahí la sesión
    // mataba el vínculo RECÍEN hecho y el teléfono quedaba desvinculado en
    // segundos (el usuario lo veía como "no se pudo vincular" y volvía a
    // empezar: bucle infinito de códigos). Una sesión registrada que llega
    // por reconexión se conecta normal, sin tocar nada.
    if (mcode && fromCommand && !options.__reconexion && state.creds?.registered) {
        try { fs.rmSync(sessionPath, { recursive: true, force: true }) } catch { }
        ;({ state, saveCreds } = await useMultiFileAuthState(sessionPath))
        console.log(chalk.yellow(`[ SUB-BOT ] Sesión vieja registrada de +${userId} limpiada para pareo nuevo.`))
    }
    // FIX: si fetchLatestBaileysVersion fallaba (sin red), roryJadiBot rechazaba y la
    // reconexión del subbot moría definitivamente. Sin versión explícita, Baileys usa la suya.
    let version
    try {
        ({ version } = await fetchLatestBaileysVersion())
    } catch (e) {
        console.error(chalk.yellow('[ SUB-BOT ] No se pudo obtener la versión de WA, usando la de Baileys:'), e.message)
    }

    const connectionOptions = {
        logger: pino({ level: 'error' }),
        printQRInTerminal: false,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' }))
        },
        // FIX ("no deja vincular"): 'Ubuntu Chrome' caía en el bad-request del
        // companion_platform_display (ver nota de arriba). 'Mac OS' + 'Chrome'
        // es la combinación canónica que WhatsApp sí acepta para el pareo.
        browser: ['Mac OS', 'Chrome', '131.0.0.0'],
        version,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        msgRetryCounterCache: new NodeCache(),
        connectTimeoutMs: 30000,
        keepAliveIntervalMs: 15000
    }

    let sock = makeWASocket(connectionOptions)
    let startTime = Math.floor(Date.now() / 1000)
    sock.isInit = false
    sock.subId = userId

    let reconnectAttempts = 0
    const MAX_RECONNECT_ATTEMPTS = 8

    let pairingRequested = false

    async function connectionUpdate(update) {
        const { connection, lastDisconnect, qr } = update

        if (qr && fromCommand && !global.isSent[userId] && !options.__reconexion) {
            if (mcode) {
                if (!esTelefonoValido(userId)) {
                    global.isSent[userId] = true
                    await conn.sendMessage(m.chat, { text: `ꕤ No pude confirmar tu número de WhatsApp desde este chat.\n> Manda *${usedPrefix || '.'}code <tu número>* con código de país (ejemplo: *${usedPrefix || '.'}code 5215512345678*).` }, { quoted: m })
                    return
                }
                if (!pairingRequested) {
                    pairingRequested = true
                    setTimeout(() => {
                        // FIX (conexión rechazada): 3 intentos + aviso claro al chat si
                        // WhatsApp no deja generar el código (antes: silencio total).
                        pedirPareoConReintentos(sock, userId, { m, conn, usedPrefix })
                            .finally(() => { pairingRequested = false })
                    }, 2500)
                }
            } else {
                try {
                    global.isSent[userId] = true
                    const qrBuffer = await qrcode.toBuffer(qr, { scale: 8 })
                    await conn.sendMessage(m.chat, {
                        image: qrBuffer,
                        caption: rtxQR
                    }, { quoted: m })
                } catch (e) {
                    console.error('[ SUB-BOT ERROR ] Error enviando QR:', e)
                    global.isSent[userId] = false
                }
            }
        }

        if (connection === 'open') {
            sock.isInit = true
            // FIX (petición del dueño): marca de tiempo de CUÁNDO quedó abierta
            // ESTA sesión. Al reconectarse/re-entrar, WhatsApp entrega de golpe
            // todo lo enviado mientras el sub estaba fuera — el filtro viejo
            // (startTime, fijado cuando arranca roryJadiBot) dejaba pasar lo
            // enviado durante la ventana de conexión y el sub contestaba papelas
            // viejas saturando la consola. Ahora el corte es EXACTAMENTE el
            // momento en que la sesión quedó abierta (con 3s de gracia por el
            // desfaze de reloj): lo anterior se ignora y se responde solo lo
            // que llega con la sesión ya abierta.
            sock.__abiertaEn = Date.now()
            const subUserJid = sock.user?.id?.split(':')[0] || userId
            const botName = sock.user?.name || sock.user?.verifiedName || 'Bot'
            const cleanJid = subUserJid.replace(/[^0-9]/g, '')
            const firstLetter = botName.charAt(0).toUpperCase()
            sock.customPrefix = `${firstLetter}/`
            // FIX: dedupe — si el mismo socket/subId ya estaba en conns, lo reemplazamos
            // en vez de duplicar la entrada (dos 'open' seguidos la duplicaban).
            const dupIdx = global.conns.findIndex(c => c?.subId === userId || c?.sock === sock)
            if (dupIdx !== -1) global.conns.splice(dupIdx, 1)
            global.conns.push({ sock, subId: userId, jid: cleanJid, name: botName, uptime: Date.now() })

            if (fromCommand && m && m.chat) {
                const botname = global.botname || 'Rory Mercury'
                // El 515 tras vincular por código es NORMAL (WhatsApp pide reinicio);
                // avisarlo evita el pánico de "se desvinculó a los segundos".
                await conn.sendMessage(m.chat, {
                    text: `❀ ¡Sub-Bot registrado con éxito!\n\n*Usuario:* @${userId}\n*Bot:* ${botname}\n\n> Usa el comando *${usedPrefix}infobot* para ver los detalles.\n> Si WhatsApp pide *reiniciar la app* en tu teléfono, es normal — el vínculo ya quedó hecho.`,
                    mentions: [m.sender]
                }, { quoted: m })
            }
        }

        if (connection === 'close') {
            const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode
            const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401 || statusCode === 403

            try {
                sock.ev.removeAllListeners()
                sock.ws?.close()
            } catch {}

            const idx = global.conns.findIndex(c => c?.subId === userId || c?.sock === sock)
            if (idx !== -1) global.conns.splice(idx, 1)

            delete global.isSent[userId]

            // FIX (conexión rechazada): si el socket cerró SIN abrirse nunca y el usuario
            // está en modo /code esperando su código, se le avisa una vez (no en cada
            // reconexión) — antes esperaba indefinidamente sin saber que la conexión falló.
            // OJO: el 515 con sesión ya REGISTRADA es el "reinicia la app" de WhatsApp
            // tras un pareo exitoso — eso NO es un fallo, no se avisa.
            const pareoExitoso = mcode && state.creds?.registered
            if (!isLoggedOut && mcode && fromCommand && m?.chat && !sock.isInit && !pareoExitoso) {
                await avisoCierrePareo(userId, { m, conn, usedPrefix, statusCode })
            }

            if (isLoggedOut) {
                console.log(chalk.red(`[ SUB-BOT ] Sesión de +${userId} desvinculada.`))
                if (fs.existsSync(sessionPath)) {
                    fs.rmSync(sessionPath, { recursive: true, force: true })
                }
            } else {
                reconnectAttempts++
                if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
                    console.log(chalk.red(`[ SUB-BOT ] +${userId} alcanzó ${MAX_RECONNECT_ATTEMPTS} intentos de reconexión. Eliminando...`))
                    if (fs.existsSync(sessionPath)) {
                        fs.rmSync(sessionPath, { recursive: true, force: true })
                    }
                    return
                }
                console.log(chalk.yellow(`[ SUB-BOT ] Reconectando +${userId} en 10s... (Intento ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`))
                // FIX (bucle "no se pudo vincular"): marcar la re-entrada como
                // reconexión — sin esto, el 515 tras el pareo EXITOSO re-entraba
                // con command:'code' + fromCommand y BORRABA la sesión recién
                // vinculada. Ahora la reconexión nunca limpia una sesión registrada.
                const opcionesReconexion = { ...options, __reconexion: true }
                // FIX: sin .catch, un rechazo aquí era una unhandledRejection y la cadena
                // de reconexión moría definitivamente aunque quedaran intentos.
                setTimeout(() => roryJadiBot(opcionesReconexion).catch(e => console.error(chalk.red('[ SUB-BOT ERROR ] Reconexión:'), e.message)), 10000)
            }
        }
    }

    // PRIMERO: Asignar el handler ANTES de listeners
    let sock_handler = null
    try {
        const handlerFile = await import('../Rory-Mercury.js')
        if (handlerFile?.handler) {
            sock_handler = handlerFile.handler.bind(sock)
            sock.handler = sock_handler
        }
    } catch (e) {
        console.error('[ SUB-BOT ERROR ] No se pudo cargar handler:', e.message)
    }

    // SEGUNDO: Registrar connection listeners
    sock.ev.on('connection.update', connectionUpdate)
    sock.ev.on('creds.update', saveCreds)

    // ANTIRAID: mismas protecciones que el bot principal (toggle por grupo,
    // estado en la db compartida)
    sock.antiraidHandler = crearAntiraidHandler(sock)
    sock.ev.on('group-participants.update', sock.antiraidHandler)

    // TERCERO: Registrar mensajes SOLO si handler existe
    if (sock_handler) {
        sock.ev.on('messages.upsert', async (chatUpdate) => {
            if (!sock.isInit) return
            // corte de reconexión: solo se procesa lo que llegó CON la sesión
            // abierta (menos 3s de gracia por desfase de reloj). El backlog que
            // WhatsApp entrega al re-entrar queda ignorado — así el sub no
            // contesta comandos viejos ni satura la consola.
            const corteMs = (sock.__abiertaEn || startTime * 1000) - 3000
            for (let msg of chatUpdate.messages) {
                if (!msg.message) continue
                let msgTime = Number(msg.messageTimestamp)
                if (!msgTime) continue
                // el timestamp llega en segundos o milisegundos según versión
                if (msgTime < 1e12) msgTime *= 1000
                if (msgTime < corteMs) continue
                try {
                    // FIX: antes se pasaba chatUpdate completo N veces (uno por mensaje del
                    // lote), así que el ÚLTIMO mensaje se procesaba N veces y los demás se
                    // perdían. Ahora cada mensaje se procesa individualmente.
                    await sock.handler({ messages: [msg], type: chatUpdate.type })
                } catch (err) {
                    console.error('[ SUB-BOT ERROR ] Error en handler:', err.message)
                }
            }
        })
    }

    return true
}

let handler = async (m, { conn, args, usedPrefix, command }) => {
    cleanInactiveSessions()

    const botJid = conn.user?.jid || conn.user?.id
    const isJadibotEnabled = global.db?.data?.settings?.[botJid]?.jadibotmd ?? true

    if (!isJadibotEnabled) {
        return m.reply(`ꕤ El comando *${command}* está desactivado actualmente.`)
    }

    let user = global.db?.data?.users?.[m.sender] || {}
    let cooldown = (user.Subs || 0) + 120000
    if (Date.now() - (user.Subs || 0) < 120000) {
        return conn.reply(m.chat, `ꕤ Debes esperar *${msToTime(cooldown - Date.now())}* para volver a solicitar un Sub-Bot.`, m)
    }

    let activeBots = global.conns.filter(c => c?.sock?.user).length
    if (activeBots >= 50) {
        return m.reply(`ꕤ Se ha alcanzado el límite de Sub-Bots activos (50/50).`)
    }

    let inputNumber = args[0] ? args[0].replace(/[^0-9]/g, '') : ''
    // FIX (bug del owner del /code): resuelve el número REAL aunque el remitente
    // llegue como @lid (antes caía a un número hardcoded y el teléfono del
    // usuario rechazaba el pareo).
    const senderNum = await resolverNumeroReal(conn, m.chat, m.sender)
    if (inputNumber && !esTelefonoValido(inputNumber)) {
        return conn.reply(m.chat, `ꕤ *${args[0]}* no parece un número de WhatsApp válido (8 a 15 dígitos, con código de país).`, m)
    }

    // FIX (seguridad): antes cualquiera podía pasar el número de OTRA persona y tomar
    // control de su sesión Sub-Bot (se cerraba su conexión viva y se reusaban sus creds).
    // Ahora un número ajeno solo se acepta si es de un owner o si esa cuenta nunca
    // creó una sesión (para no romper el modo código con números en formato distinto).
    let id = senderNum
    if (inputNumber && inputNumber !== senderNum) {
        const esOwner = (Array.isArray(global.owner) ? global.owner : []).some(o => (Array.isArray(o) ? String(o[0]) : String(o)) === inputNumber)
        const rutaBase = path.resolve(global.rutaJadiBot || global.jadi || './jadibts/')
        const sesionVinculada = fs.existsSync(path.join(rutaBase, inputNumber, 'creds.json'))
        const conexionAjenaActiva = (global.conns || []).some(c => c?.subId === inputNumber)
        if (!esOwner && (sesionVinculada || conexionAjenaActiva)) {
            return m.reply(`ꕤ El número +${inputNumber} ya tiene una sesión vinculada. Solo puedes crear un Sub-Bot con tu propio número.`)
        }
        id = inputNumber
    }
    // FIX (bug del owner): sin número real no hay pareo — se pide el número al
    // usuario en vez de generar un código para un número equivocado.
    if (!esTelefonoValido(id)) {
        return conn.reply(m.chat, `ꕤ No pude confirmar tu número de WhatsApp desde este chat.\n> Manda *${usedPrefix || '.'}code <tu número>* con código de país (ejemplo: *${usedPrefix || '.'}code 5215512345678*).`, m)
    }

    // FIX: se usa la ruta global (absoluta) y no la capturada al importar el módulo.
    let pathSubBot = path.join(path.resolve(global.rutaJadiBot || global.jadi || './jadibts/'), id)
    if (!fs.existsSync(pathSubBot)) fs.mkdirSync(pathSubBot, { recursive: true })

    global.isSent[id] = false

    const isCode = command === 'code' || (args && args.includes('--code'))
    await conn.reply(m.chat, `ꕤ Generando ${isCode ? 'código de vinculación' : 'código QR'}, por favor espera...`, m)

    // FIX: el cooldown se aplicaba ANTES de intentar crear el subbot, así que un fallo
    // (sin red, credenciales corruptas) dejaba al usuario esperando 2 minutos sin nada.
    // Ahora se marca el cooldown solo si el arranque salió bien, y los errores se
    // reportan al usuario en vez de morir en silencio.
    try {
        await roryJadiBot({
            pathSubBot,
            m,
            conn,
            args,
            usedPrefix,
            command,
            fromCommand: true
        })
        if (global.db?.data?.users?.[m.sender]) {
            global.db.data.users[m.sender].Subs = Date.now()
        }
    } catch (e) {
        console.error('[ SUB-BOT ERROR ] Fallo al iniciar subbot:', e)
        return m.reply(`ꕤ No se pudo iniciar el Sub-Bot. Intenta de nuevo en unos segundos.\n> Detalle: ${e.message}`)
    }
}

handler.help = ['jadibot', 'code']
handler.tags = ['jadibot']
// 'serbot' heredado de owner-backup.js (que lo tenía roto y además nos
// robaba 'jadibot' por orden alfabético del dispatcher)
handler.command = ['qr', 'code', 'jadibot', 'subbot', 'serbot']

export default handler