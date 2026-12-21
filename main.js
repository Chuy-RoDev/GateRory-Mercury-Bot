import { createRequire } from 'module'
import { fileURLToPath, pathToFileURL } from 'url'
import { platform } from 'process'
import fs, { readdirSync, statSync, unlinkSync, existsSync, mkdirSync, readFileSync, watch } from 'fs'
import path, { join, dirname } from 'path'
import chalk from 'chalk'
import syntaxerror from 'syntax-error'
import pino from 'pino'
import Pino from 'pino'
import { Boom } from '@hapi/boom'
import { makeWASocket, protoType, serialize } from './lib/simple.js'
import store from './lib/store.js'
import { crearAntiraidHandler } from './lib/antiraid.js'
import pkg from 'google-libphonenumber'
import { spawn } from 'child_process'
import readline from 'readline'
import NodeCache from 'node-cache'
import lodash from 'lodash'
import { roryJadiBot } from './src/commands/sockets-serbot.js'

global.getProperName = async (conn, jid) => {
    try {
        const whatsappName = await conn.getName(jid)
        if (whatsappName && typeof whatsappName === 'string' && whatsappName.trim()) {
            return whatsappName.trim()
        }
        if (global.db?.data?.users?.[jid]?.name?.trim()) {
            return global.db.data.users[jid].name.trim()
        }
        return jid.split('@')[0]
    } catch {
        return global.db?.data?.users?.[jid]?.name?.trim() || jid.split('@')[0]
    }
}
const { PhoneNumberUtil } = pkg
const phoneUtil = PhoneNumberUtil.getInstance()
const { DisconnectReason, useMultiFileAuthState, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, jidNormalizedUser } = await import('@whiskeysockets/baileys')
const { chain, debounce } = lodash

global.__filename = function filename(pathURL = import.meta.url, rmPrefix = platform !== 'win32') {
    return rmPrefix ? /file:\/\/\//.test(pathURL) ? fileURLToPath(pathURL) : pathURL : pathToFileURL(pathURL).toString()
}
global.__dirname = function dirname(pathURL) {
    return path.dirname(global.__filename(pathURL, true))
}
global.__require = function require(dir = import.meta.url) {
    return createRequire(dir)
}

if (typeof protoType === 'function') protoType();
if (typeof serialize === 'function') serialize();

const __dirname = global.__dirname(import.meta.url)

const credsFile = join(global.sessions, 'creds.json')

async function isValidPhoneNumber(number) {
    try {
        let num = String(number).replace(/\s+/g, '')
        // FIX (#26): la rama '+52 1' era muerta — num ya viene sin espacios, así que
        // replace('+52 1', ...) nunca matcheaba. '+521...' queda cubierto arriba.
        if (num.startsWith('+521')) {
            num = num.replace('+521', '+52')
        }
        const parsedNumber = phoneUtil.parseAndKeepRawInput(num)
        return phoneUtil.isValidNumber(parsedNumber)
    } catch (error) {
        return false
    }
}

async function joinChannels(sock) {
    for (const value of Object.values(global.ch || {})) {
        if (typeof value === 'string' && value.endsWith('@newsletter')) {
            await sock.newsletterFollow(value).catch(() => {})
        }
    }
}

async function _quickTest() {
    const test = await Promise.all([
        spawn('ffmpeg'),
        spawn('ffprobe'),
        spawn('ffmpeg', ['-hidebanner', '-loglevel', 'error', '-filter_complex', 'color', '-frames:v', '1', '-f', 'webp', '-']),
        spawn('convert'),
        spawn('magick'),
        spawn('gm'),
        spawn('find', ['--version']),
    ].map((p) => {
        return Promise.race([
            new Promise((resolve) => {
                p.on('close', (code) => {
                    resolve(code !== 127)
                })
            }),
            new Promise((resolve) => {
                p.on('error', (_) => resolve(false))
            })
        ])
    }))
    const [ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find] = test
    const s = global.support = { ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find }
    Object.freeze(global.support)
}

function getRelativePluginName(filePath) {
    const commandsFolder = global.__dirname(join(__dirname, './src/commands'))
    const relativePath = path.relative(commandsFolder, filePath)
    return relativePath.replace(/\\/g, '/')
}

async function loadCommandsFromFolders() {
    const commandsFolder = global.__dirname(join(__dirname, './src/commands'))
    global.plugins = {}
    async function loadFolder(folderPath, basePath = commandsFolder) {
        try {
            const items = readdirSync(folderPath)
            for (const item of items) {
                const fullPath = join(folderPath, item)
                const stat = statSync(fullPath)
                if (stat.isDirectory()) {
                    await loadFolder(fullPath, basePath)
                } else if (stat.isFile() && /\.js$/.test(item)) {
                    try {
                        const file = global.__filename(fullPath)
                        const module = await import(file)
                        const pluginName = getRelativePluginName(fullPath)
                        global.plugins[pluginName] = module.default || module
                    } catch (e) {
                        const pluginName = getRelativePluginName(fullPath)
                        console.error(chalk.rgb(220, 20, 60)(`✗ Error al cargar ${pluginName}: ${e.message}`))
                        delete global.plugins[getRelativePluginName(fullPath)]
                    }
                }
            }
        } catch (error) {
            console.error(`Error al cargar carpeta ${folderPath}:`, error)
        }
    }
    await loadFolder(commandsFolder)
    console.log(chalk.rgb(180, 20, 20)(`✓ Comandos cargados: ${Object.keys(global.plugins).length}`))
}

async function _reloadCore(_ev, filename) {
    const commandsFolder = global.__dirname(join(__dirname, './src/commands'))
    const fullPath = global.__filename(join(__dirname, filename))
    if (fullPath.startsWith(commandsFolder) && /\.js$/.test(filename)) {
        const dir = global.__filename(join(__dirname, filename), true)
        const pluginName = getRelativePluginName(dir)
        if (existsSync(dir)) {
            if (pluginName in global.plugins) {
                console.log(chalk.rgb(220, 20, 60)('ꕤ ') + chalk.rgb(180, 20, 20)('Cambio Realizado en') + chalk.rgb(220, 20, 60)(`en "${pluginName}" `) + chalk.rgb(180, 20, 20)('con éxito.'))
            } else {
                console.log(chalk.rgb(220, 20, 60)('ꕤ ') + chalk.rgb(180, 20, 20)('Plugin Añadido ') + chalk.rgb(220, 20, 60)(`"${pluginName}" `) + chalk.rgb(180, 20, 20)('con éxito.'))
            }
            const err = syntaxerror(readFileSync(dir), pluginName, {
                sourceType: 'module',
                allowAwaitOutsideFunction: true,
            })
            if (err) {
                conn.logger.error(`syntax error while loading '${pluginName}'\n${err}`)
            } else {
                try {
                    const module = await import(`${global.__filename(dir)}?update=${Date.now()}`)
                    global.plugins[pluginName] = module.default || module
                } catch (e) {
                    conn.logger.error(`error require plugin '${pluginName}'\n${e}`)
                } finally {
                    global.plugins = Object.fromEntries(
                        Object.entries(global.plugins).sort(([a], [b]) => a.localeCompare(b))
                    )
                }
            }
        } else if (!existsSync(dir)) {
            if (pluginName in global.plugins) {
                console.log(chalk.rgb(220, 20, 60)('ꕤ ') + chalk.rgb(220, 20, 60)('Plugin Eliminado ') + chalk.rgb(220, 20, 60)(`"${pluginName}" `) + chalk.rgb(220, 20, 60)('con éxito.'))
                delete global.plugins[pluginName]
            }
        }
    }
}

global.reload = debounce(_reloadCore, 100)
Object.freeze(global.reload)

function setupWatcher() {
    const commandsFolder = global.__dirname(join(__dirname, './src/commands'))
    function watchFolder(folderPath) {
        watch(folderPath, (eventType, filename) => {
            if (filename) {
                const fullPath = join(folderPath, filename)
                const stat = existsSync(fullPath) ? statSync(fullPath) : null
                if (stat && stat.isDirectory()) {
                    watchFolder(fullPath)
                } else {
                    const relativePath = path.relative(__dirname, fullPath)
                    global.reload(eventType, relativePath)
                }
            }
        })
        try {
            const items = readdirSync(folderPath)
            for (const item of items) {
                const fullPath = join(folderPath, item)
                if (statSync(fullPath).isDirectory()) {
                    watchFolder(fullPath)
                }
            }
        } catch (error) {
            console.error(`Error set up watcher for ${folderPath}:`, error)
        }
    }
    watchFolder(commandsFolder)
}

async function connectionUpdate(update) {
    const { connection, lastDisconnect, isNewLogin } = update
    global.stopped = connection
    // FIX: mantén el rastreador del estado de conexión vivo en TODAS las
    // reconexiones — reloadHandler(true) reemplaza el socket y los listeners
    // viejos mueren con él; este handler sí se re-registra en cada socket nuevo.
    if (update.connection) estadoConexionMain = update.connection
    if (update.qr) global.__qrListo = true
    if (isNewLogin) conn.isInit = true
    const code = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.output?.payload?.statusCode
    if (code && code !== DisconnectReason.loggedOut && conn?.ws.socket == null) {
        await global.reloadHandler(true).catch(console.error)
        global.timestamp.connect = new Date()
    }
    if (global.db.data == null) global.loadDatabase()
    if (update.qr != 0 && update.qr != undefined || methodCodeQR) {
        if (opcion == '1' || methodCodeQR) {
            console.log(chalk.rgb(220, 20, 60)(`[ 青 ]  Escanea este código QR`))
        }
    }
    if (connection === "open") {
        const userName = conn.user.name || conn.user.verifiedName || "Desconocido"
        await joinChannels(conn)
        console.log(chalk.rgb(220, 20, 60)(`[ 青 ]  Conectado a: ${userName}`))
        const restartFile = join(__dirname, './src/json/restart.json')
        if (existsSync(restartFile)) {
            try {
                const data = JSON.parse(readFileSync(restartFile))
                await conn.sendMessage(data.chat, { text: 'ꕤ Reiniciado con éxito, nuevamente en línea.', edit: data.key })
                unlinkSync(restartFile)
            } catch (e) {
                console.error('Error al editar mensaje de reinicio:', e)
            }
        }
    }
    let reason = new Boom(lastDisconnect?.error)?.output?.statusCode
    if (connection === "close") {
        // FIX: sesión invalidada/expirada por WhatsApp (loggedOut 401, forbidden 403,
        // methodNotAllowed 405, multideviceMismatch 411). Solo se limpia y renace si
        // la sesión ESTABA registrada (sesión muerta real). Con una sesión SIN
        // registrar esos códigos son rechazos del registro (p. ej. librería vieja
        // vs protocolo nuevo de WhatsApp): limpiar no ayuda — se reconecta y el
        // aviso dice qué revisar.
        if ([401, 403, 405, 411].includes(reason)) {
            if (conn?.authState?.creds?.registered) {
                if (global.__renovandoSesion) return
                global.__renovandoSesion = true
                console.log(chalk.rgb(220, 20, 60)(`→ (${reason}) › Sesión inválida/expirada: se limpia y se reinicia el bot para generar un NUEVO código de emparejamiento`))
                try {
                    for (const f of readdirSync(global.sessions, { withFileTypes: true })) {
                        if (f.isFile() && f.name.endsWith('.json')) unlinkSync(join(global.sessions, f.name))
                    }
                    console.log(chalk.rgb(220, 20, 60)('→ Sessions/ limpiada. Reiniciando el proceso...'))
                } catch (e) {
                    console.error('No se pudo limpiar Sessions/:', e.message)
                }
                setTimeout(() => {
                    try {
                        spawn(process.argv[0], process.argv.slice(1), { detached: true, stdio: 'inherit' }).unref()
                    } catch (e) {
                        console.error('No se pudo relanzar el proceso, arráncalo de nuevo:', e.message)
                    }
                    process.exit(0)
                }, 1500)
                return
            }
            console.log(chalk.rgb(220, 20, 60)(`→ (${reason}) › WhatsApp rechazó el registro de la sesión nueva — reintentando (si persiste, actualiza Baileys: el protocolo cambió)`))
        }
        if (reason === 440) {
            console.log(chalk.rgb(220, 20, 60)('→ (440) › OTRA instancia está conectada con esta misma sesión: ciérrala (pm2 / pkill) y vuelve a iniciar.'))
        }
        console.log(chalk.rgb(220, 20, 60)("→ Reconectando el Bot Principal..."))
        await global.reloadHandler(true).catch(console.error)
    }
}

const raidTracker = new Map()

// FIX (#30): muteHandler consultaba groupMetadata por CADA mensaje de grupo con
// LID (dos consultas por mensaje: resolver el remitente y chequear admin del
// bot) → lag notable en grupos grandes. Caché de 30s por chat.
const metaCacheMute = new Map()
const getMetaMute = async (conn, chat) => {
    const hit = metaCacheMute.get(chat)
    if (hit && Date.now() - hit.t < 30000) return hit.meta
    const meta = await conn.groupMetadata(chat).catch(() => null)
    metaCacheMute.set(chat, { meta, t: Date.now() })
    const ahora = Date.now()
    for (const [k, v] of metaCacheMute) if (ahora - v.t > 30000) metaCacheMute.delete(k)
    return meta
}

global.reloadHandler = async function (restatConn) {
    try {
        const Handler = await import(`./src/Rory-Mercury.js?update=${Date.now()}`).catch(console.error)
        if (Handler && Handler.handler) {
            handler = Handler.handler
        }
    } catch (e) { console.error(e) }
    if (restatConn) {
        const oldChats = global.conn.chats
        try { global.conn.ws.close() } catch { }
        conn.ev.removeAllListeners()
        global.conn = makeWASocket(connectionOptions, { chats: oldChats })
        isInit = true
    }
    if (!isInit) {
        // FIX: con el binding temprano de connectionUpdate, al llegar aquí los
        // handlers de mensajes aún no existen — EventEmitter.off con undefined
        // lanza TypeError. Guardas para que el rebinding sea seguro siempre.
        if (conn.handler) conn.ev.off('messages.upsert', conn.handler)
        if (conn.muteHandler) conn.ev.off('messages.upsert', conn.muteHandler)
        if (conn.connectionUpdate) conn.ev.off('connection.update', conn.connectionUpdate)
        if (conn.credsUpdate) conn.ev.off('creds.update', conn.credsUpdate)
        if (conn.antiraidHandler) conn.ev.off('group-participants.update', conn.antiraidHandler)
    }
    conn.handler = handler.bind(global.conn)
    conn.connectionUpdate = connectionUpdate.bind(global.conn)
    conn.credsUpdate = saveCreds.bind(global.conn, true)

    // ─────────────────────────────────────────────────────────
    // ANTIRAID
    // ─────────────────────────────────────────────────────────
    conn.antiraidHandler = async (update) => {
        try {
            const { id: groupId, participants, action } = update
            if (action !== 'demote') return
            const chatData = global.db?.data?.chats?.[groupId]
            if (!chatData?.antiRaid) return
            const now = Date.now()
            const ONE_MINUTE = 60 * 1000
            if (!raidTracker.has(groupId)) raidTracker.set(groupId, [])
            const demoteLog = raidTracker.get(groupId)
            for (const jid of participants) {
                demoteLog.push({ jid, time: now })
            }
            const recent = demoteLog.filter(e => now - e.time < ONE_MINUTE)
            raidTracker.set(groupId, recent)
            if (recent.length < 2) return
            raidTracker.set(groupId, [])
            const groupMetadata = await conn.groupMetadata(groupId).catch(() => null)
            if (!groupMetadata) return
            const botJid = conn.user?.jid
            // FIX (#25): en grupos LID los participantes no traen el JID de teléfono —
            // comparar p.jid crudo contra la lista de owners dejaba al dueño (y al
            // PROPIO bot) fuera de la protección y el antiraid los degradaba. Ahora
            // se normaliza cada participante (pn↔lid) y se valida con los helpers
            // de config.js (mismoJidDominio / esOwnerJid), alimentando además el
            // lidMap con los pares de este grupo.
            const paresLid = groupMetadata.participants.map(p => global.normalizaParticipante(p))
            for (const norm of paresLid) {
                if (norm.pn && norm.lid && !global.lidMap[norm.lid]) global.lidMap[norm.lid] = norm.pn
            }
            const esProtegido = (p, norm) => {
                return global.mismoJidDominio(p.jid, botJid) ||
                    global.mismoJidDominio(p.id, botJid) ||
                    global.mismoJidDominio(norm.pn, botJid) ||
                    global.esOwnerJid(p.jid) || global.esOwnerJid(norm.pn) || global.esOwnerJid(norm.lid)
            }
            const toRemove = groupMetadata.participants
                .filter((p, i) => (p.admin === 'admin' || p.admin === 'superadmin') && !esProtegido(p, paresLid[i]))
                .map(p => p.jid || p.id)
            for (const jid of toRemove) {
                await conn.groupParticipantsUpdate(groupId, [jid], 'demote').catch(() => null)
            }
            const lista = toRemove.map(j => `@${j.split('@')[0]}`).join(', ')
            await conn.sendMessage(groupId, {
                text: `🛡️ *ANTIRAID ACTIVADO*\n\nSe detectaron ${recent.length} demotes en menos de 1 minuto.\n\nPermisos de admin removidos a:\n${lista || 'ninguno'}\n\nContacta al propietario si fue un error.`,
                mentions: toRemove
            })
        } catch (e) {
            console.error('AntiRaid error:', e)
        }
    }

    // ─────────────────────────────────────────────────────────
    // MUTE — listener dedicado
    // ─────────────────────────────────────────────────────────
   conn.muteHandler = async (upsert) => {
    try {
        const messages = upsert.messages
        for (const msg of messages) {
            if (!msg.key?.remoteJid?.endsWith('@g.us')) continue
            if (msg.key?.fromMe) continue
            const chat = msg.key.remoteJid
let sender = msg.participant || msg.key?.participant || ''
if (sender.includes('@lid')) {
    try {
        const meta = await getMetaMute(conn, chat)
        if (meta) {
            const found = meta.participants.find(p => 
                p.lid === sender || 
                p.lid?.split('@')[0] === sender.split('@')[0]
            )
            if (found) sender = found.jid || found.id || sender
        }
    } catch {}
}            if (!sender) continue
            if (!global.db?.data?.mutedUsers) global.db.data.mutedUsers = {}
            const mutedUsers = global.db.data.mutedUsers
            const key = `${chat}:${sender}`
            const entry = mutedUsers[key]
            if (!entry) continue
            if (entry.expire !== -1 && Date.now() > entry.expire) {
                delete mutedUsers[key]
                continue
            }
            try {
                const groupMetadata = await getMetaMute(conn, chat)
                if (!groupMetadata) continue
                const botJid = conn.user.jid
                const botParticipant = groupMetadata.participants.find(p => p.jid === botJid || p.id === botJid)
                const botIsAdmin = botParticipant?.admin === 'admin' || botParticipant?.admin === 'superadmin'
                if (botIsAdmin) {
                    await conn.sendMessage(chat, { 
                        delete: {
                            remoteJid: chat,
                            id: msg.key.id,
                            fromMe: false,
                            participant: sender
                        }
                    }).catch(e => console.log('DELETE ERROR:', e.message))
                }
            } catch {}
        }
    } catch (e) {
        console.error('MuteHandler error:', e)
    }
}

    // ANTIRAID — listener de group-participants.update (alta/promote/demote).
    // FIX: antes aquí abajo se registraba conn.antiraidHandler SIN estar
    // definido (undefined). Ahora la fábrica de lib/antiraid.js lo crea.
    conn.antiraidHandler = crearAntiraidHandler(conn)

    conn.ev.on('messages.upsert', conn.handler)
    conn.ev.on('messages.upsert', conn.muteHandler)
    conn.ev.on('connection.update', conn.connectionUpdate)
    conn.ev.on('creds.update', conn.credsUpdate)
    conn.ev.on('group-participants.update', conn.antiraidHandler)

    isInit = false
    return true
}

const tmpDirCheck = join(__dirname, 'tmp')
if (!existsSync(tmpDirCheck)) mkdirSync(tmpDirCheck, { recursive: true })

await global.loadDatabase()

const { state, saveState, saveCreds } = await useMultiFileAuthState(global.sessions)
const msgRetryCounterCache = new NodeCache({ stdTTL: 0, checkperiod: 0 })
const userDevicesCache = new NodeCache({ stdTTL: 0, checkperiod: 0 })
// FIX (#23): sin internet este fetch rechazaba y el proceso moría (bucle pm2).
// Con catch y version=undefined, Baileys usa su versión interna y el bot arranca
// igual; cuando vuelva la red, la consulta vuelve a funcionar sola.
let version
try {
    ({ version } = await fetchLatestBaileysVersion())
} catch (e) {
    console.warn(chalk.rgb(220, 20, 60)('⚠ No se pudo consultar la versión de WhatsApp (¿sin internet?) — se usa la versión interna de Baileys.'))
}
let phoneNumber = global.botNumber
const methodCodeQR = process.argv.includes("qr")
const methodCode = !!phoneNumber || process.argv.includes("code")
const MethodMobile = process.argv.includes("mobile")

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const question = (texto) => new Promise((resolver) => rl.question(texto, resolver))
let opcion

if (methodCodeQR) opcion = '1'

// FIX: el menú no puede depender de la EXISTENCIA de creds.json — Baileys crea
// ese archivo en el primer handshake aunque el login nunca se complete. La
// condición real de "sesión sin registrar" es creds.registered.
if (!methodCodeQR && !methodCode && !state.creds.registered) {
    do {
        console.log('')
        console.log(chalk.rgb(220, 20, 60)('   ¿Cómo quieres conectar?'))
        console.log(chalk.rgb(220, 20, 60)('   ') + chalk.rgb(180, 20, 20)('1) ') + chalk.rgb(220, 20, 60)('Usar código QR'))
        console.log(chalk.rgb(220, 20, 60)('   ') + chalk.rgb(180, 20, 20)('2) ') + chalk.rgb(220, 20, 60)('Usar código de 8 dígitos'))
        console.log(chalk.rgb(220, 20, 60)('   » Tu opción: '))
        opcion = await question('')
        if (!/^[1-2]$/.test(opcion)) {
            console.log(chalk.rgb(220, 20, 60)('   Solo opciones 1 o 2'))
        }
    } while (opcion !== '1' && opcion !== '2')
}


const connectionOptions = {
    logger: pino({ level: 'silent' }),
    printQRInTerminal: opcion == '1' ? true : methodCodeQR ? true : false,
    mobile: MethodMobile,
    browser: ["Ubuntu", "Chrome", "118.0.0.0"],
    auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, Pino({ level: "fatal" }).child({ level: "fatal" })),
    },
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
    getMessage: async (key) => {
        try {
            let jid = jidNormalizedUser(key.remoteJid)
            let msg = await store.loadMessage(jid, key.id)
            return msg?.message || ""
        } catch (error) { return "" }
    },
    msgRetryCounterCache: msgRetryCounterCache,
    userDevicesCache: userDevicesCache,
    defaultQueryTimeoutMs: 5000,
    cachedGroupMetadata: (jid) => global.conn?.chats?.[jid] ?? {},
    version: version,
    keepAliveIntervalMs: 15000,
    maxIdleTimeMs: 20000,
    connectTimeoutMs: 30000,
    fireInitQueries: false,
    txnUpdateTimeoutMs: 5000,
    retryRequestDelayMs: 500,
    delayJitterMs: [100, 750],
    maxMsgRetryCount: 1,
    shouldIgnoreJid: (jid) => false,
    appStateMacVerification: { patch: false, snapshot: false },
    validateFingerprint: false,
    connectionStrategy: 'balanced',
    maxConnectionAttempts: 5,
    maxWaitForConnection: 60000,
    qrTimeout: 60000,
}

// FIX (bug principal del "no da code"): con sesión SIN registrar, WhatsApp
// completa el handshake y CIERRA la primera conexión en ~2-3s (ciclo 515 del
// registro). Si el usuario tarda en escribir el número, el binding de
// connectionUpdate del final de main.js corre DESPUÉS de ese cierre: quedó
// sin manejar → sin reconexión → sin qr → sin código para siempre. Se vincula
// INMEDIATAMENTE tras crear el socket (verificado en sandbox: el ciclo completo
// connecting→close ocurre antes del prompt del número).
let isInit = true
global.conn = makeWASocket(connectionOptions)
conn.ev.on("creds.update", saveCreds)
conn.connectionUpdate = connectionUpdate.bind(global.conn)
conn.ev.on('connection.update', conn.connectionUpdate)
isInit = false // el reloadHandler() del final hará off()+on(): sin duplicados
// FIX: visibilidad del estado del login — antes un fallo de sesión (o una
// sesión muerta reintentando en silencio) se veía como silencio total.
console.log(chalk.rgb(220, 20, 60)(`→ Sesión: ${conn.authState.creds.registered ? 'registrada — conectando con WhatsApp...' : 'sin registrar — iniciando emparejamiento...'}`))

// FIX (emparejamiento por código): requestPairingCode exige la conexión WS
// ABIERTA — antes se pedía con un setTimeout de 1s, en plena negociación del
// handshake, y moría con "Connection Closed" (428) como rechazo no manejado:
// sin código, sin reintentos y con el bot colgado en el login. Ahora se
// rastrea el estado real (connection.update) y se espera a que abra (tope 60s)
// antes de pedir el código, con 3 reintentos espaciados y catch propio.
let estadoConexionMain = null
// FIX (la causa real del "no da code"): una sesión SIN REGISTRAR nunca llega a
// connection === 'open' — Baileys solo emite 'open' tras completar el ENLACE
// (socket.js:765, después del pairing). El momento en que la conexión está
// LISTA para pedir el código es el primer evento qr (socket.js:721: handshake
// completo y el servidor esperando el registro). Esperar 'open' garantizaba el
// timeout de 60s y que el código jamás se generara.
conn.ev.on('connection.update', (u) => {
    if (u.connection) estadoConexionMain = u.connection
    if (u.qr) global.__qrListo = true
})
async function pedirCodigoEmparejamiento(conexion, numero) {
    const esperarLista = async (topeMs) => {
        const t0 = Date.now()
        // lista = primer qr recibido (handshake completo, servidor esperando el
        // registro) o, en una sesión ya autenticada, connection === 'open'
        while (!(global.__qrListo || estadoConexionMain === 'open') && Date.now() - t0 < topeMs) await new Promise(r => setTimeout(r, 250))
        return !!(global.__qrListo || estadoConexionMain === 'open')
    }
    if (!await esperarLista(60000)) throw new Error('la conexión con WhatsApp no completó el handshake en 60s — revisa el internet del servidor y vuelve a iniciar')
    for (let intento = 1; intento <= 3; intento++) {
        // entre intentos: WhatsApp pudo cerrar la conexión tras un fallo —
        // espera a que Baileys la reabra antes de pedir el código otra vez
        if (intento > 1 && !await esperarLista(20000)) break
        try {
            // SIEMPRE sobre el socket vivo actual: el socket inicial muere en el
            // ciclo 515 y connectionUpdate crea uno nuevo — el código debe salir
            // por el socket que está en el flujo de registro
            let codeBot = await global.conn.requestPairingCode(numero)
            codeBot = codeBot.match(/.{1,4}/g)?.join("-") || codeBot
            console.log(chalk.rgb(220, 20, 60)('🔐 CÓDIGO GENERADO'))
            console.log(chalk.rgb(180, 20, 20)('──────────────────────────'))
            console.log(chalk.rgb(220, 20, 60)('╔══════════════════════╗'))
            console.log(chalk.rgb(220, 20, 60)('║       ' + codeBot + '       ║'))
            console.log(chalk.rgb(220, 20, 60)('╚══════════════════════╝'))
            console.log(chalk.rgb(180, 20, 20)('──────────────────────────'))
            return
        } catch (e) {
            console.error(chalk.rgb(220, 20, 60)(`✗ intento ${intento}/3 del código falló: ${e?.message || e}`))
            if (intento < 3) await new Promise(r => setTimeout(r, 3000))
        }
    }
    throw new Error('no se pudo generar el código de emparejamiento tras 3 intentos — reinicia el bot para volver a intentarlo')
}

// FIX: la sesión sin registrar se detecta por creds.registered, NO por la
// existencia de creds.json — Baileys escribe ese archivo en el primer handshake
// y el propio requestPairingCode lo escribe ANTES de pedir el código: tras
// cualquier intento fallido el archivo ya existía y este bloque quedaba
// saltado para siempre (sin código, sin QR, bot mudo en el login).
if (opcion === '2' || methodCode) {
    opcion = '2'
    if (!conn.authState.creds.registered) {
            let addNumber
            if (!!phoneNumber) {
                addNumber = String(phoneNumber).replace(/[^0-9]/g, '')
            } else {
                do {
                    console.log(chalk.rgb(220, 20, 60)('🐺 INGRESAR NÚMERO'))
                    console.log(chalk.rgb(180, 20, 20)('[+] '))
                    phoneNumber = await question('')
                    phoneNumber = String(phoneNumber).replace(/\D/g, '')
                    if (!phoneNumber.startsWith('+')) phoneNumber = `+${phoneNumber}`
                } while (!await isValidPhoneNumber(phoneNumber))
                rl.close()
                addNumber = phoneNumber.replace(/\D/g, '')
            }
            // FIX: el código se pide SIEMPRE (cuando botNumber ya venía definido
            // esta rama nunca lo pedía) y SOLO con la conexión abierta, con catch
            // propio — nada de rechazos sin manejar colgando el login.
            pedirCodigoEmparejamiento(conn, addNumber)
                .catch(e => console.error(chalk.rgb(220, 20, 60)('✗ emparejamiento: ' + (e?.message || e))))
        }
}

process.on('uncaughtException', console.error)
process.on('unhandledRejection', (reason, promise) => {
    console.error("Rechazo no manejado detectado:", reason)
})

const HandlerImport = await import('./src/Rory-Mercury.js')
let handler = HandlerImport.handler

_quickTest().catch(console.error)

// FIX: la reconexión de Sub-Bots la maneja index.js con la ruta correcta.
// Este bloque dependía de un global del bot base (variable nunca definida en
// config.js, así que era código muerto) y además construía una ruta inexistente
// al hacer join(__dirname, './' + ruta_absoluta). Aquí solo dejamos la ruta bien puesta.
global.rutaJadiBot = global.jadi

if (!global.opts['test']) {
    if (global.db) setInterval(async () => {
        // FIX: sin try/catch, un fallo de escritura (disco lleno, EACCES...) rechazaba
        // la promesa en silencio y el guardado seguía fallando cada 30s sin aviso.
        try {
            if (global.db.data) await global.db.write()
        } catch (e) {
            console.error('[DB] Error guardando la base de datos:', e.message)
        }
        if (global.opts['autocleartmp'] && global.support?.find) {
            // FIX (#26): la lista duplicaba tmp/ y añadía tmp/Sessions/SubBot (ruta
            // anidada que nunca existe). Un solo tmp/ y -maxdepth 1 (igual que el
            // limpiador manual: nunca tocar subcarpetas de un trabajo en curso).
            const tmp = [join(__dirname, 'tmp')]
            tmp.forEach((filename) => spawn('find', [filename, '-maxdepth', '1', '-amin', '3', '-type', 'f', '-delete']))
        }
    }, 30 * 1000)
}

setInterval(async () => {
    const tmpDirInterval = join(__dirname, 'tmp')
    try {
        if (existsSync(tmpDirInterval)) {
            const filenames = readdirSync(tmpDirInterval)
            filenames.forEach(file => {
                const filePath = join(tmpDirInterval, file)
                try {
                    const stats = statSync(filePath)
                    // FIX: antes borraba TODO el contenido de tmp/ cada 30s sin importar la
                    // edad. Si un comando tardaba >30s (descarga/ffmpeg), su archivo se
                    // eliminaba en pleno uso y fallaba con ENOENT sin razón aparente.
                    // Ahora solo se borran archivos con más de 3 minutos.
                    const MIN_3 = 3 * 60 * 1000
                    if (stats.isFile() && (Date.now() - stats.mtimeMs) > MIN_3 && !filePath.includes('Sessions') && !filePath.includes('sessions') && file !== 'config.json') {
                        unlinkSync(filePath)
                    }
                } catch { }
            })
        }
    } catch { }
}, 30 * 1000)

loadCommandsFromFolders().then((_) => Object.keys(global.plugins)).catch(console.error)

conn.isInit = false
console.log(chalk.rgb(139, 0, 0)('╔══════════════════════════════╗'))
console.log(chalk.rgb(220, 20, 60).bold('║     ❤️  Rory-Bot   LISTO     ║'))
console.log(chalk.rgb(139, 0, 0)('╚══════════════════════════════╝'))

setupWatcher()
await global.reloadHandler()