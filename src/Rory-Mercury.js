import { smsg } from "../lib/simple.js"
import { checkCooldown } from "../lib/cooldown.js"
import { tieneSesionR34 } from "../lib/r34flow.js"
import { logPluginError } from "../lib/pluginlog.js"
import { format } from "util"
import { fileURLToPath } from "url"
import path, { join } from "path"
import fs, { unwatchFile, watchFile } from "fs"
import chalk from "chalk"
import fetch from "node-fetch"
import ws from "ws"

// (proto eliminado: era un import muerto y .default de baileys no expone proto en ESM)

// [ UTILIDADES GENERALES ]
// Funciones básicas para que el código fluya: validar números, hacer pausas (delay)
// y una caché para no saturar al bot pidiendo la info de los grupos a cada rato.
const isNumber = x => typeof x === "number" && !isNaN(x)
const delay = ms => isNumber(ms) && new Promise(resolve => setTimeout(resolve, ms))
const groupMetadataCache = new Map()

export async function handler(chatUpdate) {
    this.msgqueque = this.msgqueque || []
    this.uptime = this.uptime || Date.now()
    if (!chatUpdate) return

    this.pushMessage(chatUpdate.messages).catch(() => null)

    // FIX (#24): antes solo se procesaba el ÚLTIMO mensaje del lote
    // (messages[messages.length - 1]). Tras una reconexión, WhatsApp entrega
    // varios mensajes juntos en un solo upsert y todos menos el último se
    // perdían (comandos ignorados sin explicación). Ahora se procesan TODOS
    // los mensajes del lote, en orden, cada uno con su try/catch/finally.
    for (const mensaje of (chatUpdate.messages || [])) {
        await procesarMensaje.call(this, mensaje, chatUpdate)
    }
}

async function procesarMensaje(m, chatUpdate) {
    if (!m) return

    // [ NORMALIZACIÓN Y BASE DE DATOS ]
    // Limpiamos los JIDs para quedarnos solo con los números reales (sin @lid o @s.whatsapp.net).
    // Luego revisamos la base de datos: si el usuario, el chat o el bot no existen,
    // los registramos automáticamente con sus valores por defecto para que no explote nada "Si explota algo informalo al dev XDDDDDD".
    const parseNum = v => {
        if (!v) return ""
        const str = Array.isArray(v) ? v[0] : v
        const base = String(str).split('@')[0].split(':')[0]
        return base.replace(/[^0-9]/g, "")
    }
    // FIX (Baileys 7.1 + LID): sock.user NO trae .jid — trae { id, lid, name } y el
    // id puede venir en formato PN o LID. El primaryBot que guarda /setprimary puede
    // venir de una mención @lid o del número PN, así que cada socket se identifica
    // con TODOS sus formatos (id/jid/lid). Sin esto el gate jamás le daba la
    // primacía al sub aunque el /setprimary hubiera guardado bien ("seguía igual").
    const digitosDeSocket = (u) => {
        const set = new Set()
        for (const v of [u?.id, u?.jid, u?.lid]) {
            const d = parseNum(v)
            if (d) set.add(d)
        }
        return set
    }

    if (global.db.data == null) await global.loadDatabase()

    try {
        try {
            m = smsg(this, m) || m
        } catch (e) {
            return
        }

        if (!m || m.isBaileys) return
        m.exp = 0

        // FIX (doble /tag): el mismo id de mensaje puede entrar dos veces —
        // WhatsApp re-entrega el upsert, o llega el eco de lo que el propio bot
        // relayeó (el /tag sale por relayMessage directo, no por sendMessage,
        // así que su eco no queda marcado en ultimosEnviados). Mismo id = se
        // procesa UNA sola vez por socket. Registro con TTL de 60s.
        this.__idsVistos = this.__idsVistos || new Map()
        if (m.id) {
            if (this.__idsVistos.has(m.id)) return
            this.__idsVistos.set(m.id, Date.now())
            if (this.__idsVistos.size > 400) {
                const corte = Date.now() - 60000
                for (const [k, t] of this.__idsVistos) if (t < corte) this.__idsVistos.delete(k)
                if (this.__idsVistos.size > 400) for (const k of [...this.__idsVistos.keys()].slice(0, 200)) this.__idsVistos.delete(k)
            }
        }

        const { sender, chat: mChat, name: mName } = m
        const db = global.db.data

        if (!db.users[sender]) db.users[sender] = { name: mName, exp: 0, coin: 0, bank: 0, level: 0, health: 100, genre: "", birth: "", marry: "", description: "", packstickers: null, premium: false, premiumTime: 0, banned: false, bannedReason: "", commands: 0, afk: -1, afkReason: "", warn: 0 }
        if (!db.chats[mChat]) db.chats[mChat] = { isBanned: false, isMute: false, welcome: global.modes.welcome, sWelcome: "", sBye: "", detect: global.modes.detect, primaryBot: null, modoadmin: global.modes.modoadmin, antiLink: global.modes.antilink, nsfw: global.modes.nsfw, economy: global.modes.economy, gacha: global.modes.gacha }
        if (!db.settings[this.user.jid]) db.settings[this.user.jid] = { self: global.modes.self, jadibotmd: global.modes.jadibotmd, autoread: global.modes.autoread, autoreaction: global.modes.autoreaction, anticall: global.modes.anticall }

        const user = db.users[sender]
        const chat = db.chats[mChat]
        const settings = db.settings[this.user.jid]

        const currentBotDigits = parseNum(this.user?.jid || this.user?.id)
        const mainBotDigits = parseNum(global.conn?.user?.jid || global.conn?.user?.id)
        const isSubBot = Boolean(this.isSubBot || this.isJadiBot) || Boolean(mainBotDigits && currentBotDigits !== mainBotDigits)
        const isMainBot = !isSubBot
        // Todos los formatos de ESTE socket (PN y LID) — lo usa el gate de primacía
        // y el lookup del nombre del subbot en global.conns.
        const misDigitos = digitosDeSocket(this.user)

        if (m.text && /^[#./!]?autorw/i.test(m.text.trim()) && isSubBot) return

        const primaryDigits = parseNum(chat.primaryBot)
        let isPrimary = false

        if (primaryDigits) {
            // FIX (sub-bot muerto): el gate solo miraba si el primary estaba en
            // global.conns — un sub con el ws medio muerto (reconectando,
            // CLOSING) o cuya cuenta SALIÓ del grupo seguía "vivo" en la lista,
            // el grupo quedaba mudo y el dueño no podía ni volver al principal
            // (el estándar /setprimary lo ignoraba el propio gate). Ahora:
            // · el principal de fábrica SIEMPRE cuenta como vivo, y
            // · un sub solo es primary si su ws está ABIERTO de verdad Y sigue
            //   siendo miembro del grupo; si no, se revierte al principal solo.
            const mainEsPrimary = digitosDeSocket(global.conn?.user).has(primaryDigits)
            let subPrimaryVivo = null
            if (!mainEsPrimary && Array.isArray(global.conns)) {
                subPrimaryVivo = global.conns.find(c => {
                    if (!c?.sock) return false
                    const rs = c.sock.ws?.socket?.readyState ?? c.sock.ws?.readyState
                    if (rs !== undefined && rs !== ws.OPEN) return false
                    return digitosDeSocket(c.sock?.user).has(primaryDigits) ||
                        parseNum(c.user?.jid) === primaryDigits ||
                        parseNum(c.jid) === primaryDigits ||
                        parseNum(c.subId) === primaryDigits
                })
            }
            const isPrimaryAlive = mainEsPrimary || Boolean(subPrimaryVivo)
            if (isPrimaryAlive) {
                isPrimary = misDigitos.has(primaryDigits)
                // ¿El sub con la primacía sigue EN el grupo? Si su cuenta salió,
                // nunca ve los mensajes y el grupo queda mudo → se revierte.
                // Solo con participantes reales (metadata caída = [] → no se toca).
                if (subPrimaryVivo && m.isGroup) {
                    try {
                        const ahoraMeta = Date.now()
                        let metaParts = null
                        const cacheado = groupMetadataCache.get(mChat)
                        if (cacheado && ahoraMeta - cacheado.timestamp < 15000) {
                            metaParts = cacheado.participants
                        } else {
                            const meta = await this.groupMetadata(mChat).catch(() => ({}))
                            metaParts = (meta.participants || []).map(p => global.normalizaParticipante(p))
                            if (metaParts.length) groupMetadataCache.set(mChat, { metadata: meta, participants: metaParts, timestamp: ahoraMeta })
                        }
                        if (metaParts && metaParts.length) {
                            const digitosSub = new Set([
                                parseNum(subPrimaryVivo.jid), parseNum(subPrimaryVivo.subId),
                                ...digitosDeSocket(subPrimaryVivo.sock?.user)
                            ])
                            const sigueDentro = metaParts.some(u =>
                                (u.pn && digitosSub.has(parseNum(u.pn))) ||
                                (u.lid && digitosSub.has(parseNum(u.lid))))
                            if (!sigueDentro) {
                                chat.primaryBot = null
                                isPrimary = isMainBot
                            }
                        }
                    } catch { }
                }
            } else {
                chat.primaryBot = null
                isPrimary = isMainBot
            }
        } else {
            isPrimary = isMainBot
        }

        // [ PREFIJOS Y DETECCIÓN DE COMANDOS ]
        // El bot principal responde al prefijo estándar (/ : 🖤). Los subbots solo responden
        // a su prefijo propio: inicial del nombre o nombre completo + "/" (ej: "P/menu" o "perez/menu").
        // FIX (sub-bot): la lista de exentos era la fuente del bug clásico "el principal
        // y el sub responden a la vez". Exentaba setprimary/setprefix/prefix/ginfo/c/
        // claim/rollwaifu/rw — o sea, AMBOS sockets ejecutaban el mismo comando:
        // /setprimary respondía dos veces (el "le daba primary al sub" que se veía
        // doble), y rw/c/claim/rollwaifu (alias de GACHA) consumían rolls y cooldown
        // por duplicado. Ahora siguen las reglas normales de primacía.
        // EXCEPCIÓN (petición del dueño): /setprimary queda exento — si el sub con
        // la primacía se cae o sale del grupo, el principal TIENE que poder atender
        // el /setprimary que lo reverte (el dedupe de sockets-setprimary.js evita
        // la doble respuesta). También vale la forma con prefijo de sub
        // ("p/setprimary") para que el revert funcione igual sin importar quién
        // iba a atenderlo.
        const textoCrudoCmd = m.text?.trim() || ''
        const mSubPrefix = /^([a-z0-9]{1,24})\/setprimary(\s+|$)/i.exec(textoCrudoCmd)
        const isExemptCmd = /^[/.!:🖤]?(setprimary|autorw)(\s+|$)/i.test(textoCrudoCmd) || Boolean(mSubPrefix)

        if (m.text && !isExemptCmd) {
            const textTrimmed = m.text.trim()
            // FIX (prefijos): la regex traía (# . / !) de la base vieja — los
            // prefijos reales son (/ : 🖤) y con ":" o "🖤" un socket sin primacía
            // no reconocía el comando como estándar (grupos mudos según quién
            // tenga la primacía).
            const startsWithStandardPrefix = /^[/.!:🖤]/i.test(textTrimmed)

            // [ RESOLUCIÓN DEL NOMBRE DEL SUBBOT ]
            // Probamos varias fuentes porque ninguna es 100% confiable:
            // 1) propiedades custom que el manager le haya puesto a la conexión
            // 2) el objeto dentro de global.conns (por referencia o por JID)
            // 3) el nombre de perfil de WhatsApp de la cuenta subbot
            // FIX (sub-bot): este bloque se calcula SIEMPRE (no solo para sockets
            // sin primacía) — un sub que ES el primary también tiene que poder
            // usar su prefijo propio "P/menu"; antes se quedaba mudo con él.
            let subName = this.nombreSubbot || this.subibName || this.botName ||
                this.user?.name || this.user?.verifiedName || ''

            if (Array.isArray(global.conns)) {
                const subData = global.conns.find(c =>
                    c === this ||
                    c.sock === this ||
                    (c.user?.jid && misDigitos.has(parseNum(c.user.jid))) ||
                    (c.jid && misDigitos.has(parseNum(c.jid)))
                )
                if (subData) {
                    subName = subData.nombreSubbot || subData.subibName || subData.botName ||
                        subData.name || subData.user?.name || subData.user?.verifiedName || subName
                }
            }

            const cleanName = String(subName).trim().toLowerCase().replace(/[^a-z0-9]/g, '')

            let myPrefixes = []
            if (this.customPrefix) {
                // Si el customPrefix no termina en "/", lo agregamos.
                // Evita que customPrefix="P" convierta "P/menu" en "//menu"
                const cp = String(this.customPrefix)
                myPrefixes.push(cp.endsWith('/') ? cp : cp + '/')
            }
            if (cleanName.length > 0) {
                myPrefixes.push(`${cleanName[0]}/`)
                if (cleanName.length > 1) myPrefixes.push(`${cleanName}/`)
            }

            // Log de diagnóstico: máximo 1 línea cada 30s por conexión
            if (!this.__lastPrefixLog || Date.now() - this.__lastPrefixLog > 30000) {
                this.__lastPrefixLog = Date.now()
                console.log(chalk.magenta(`[SUBBOT ${currentBotDigits || '?'}] nombre="${subName}" limpio="${cleanName}" prefijos=${JSON.stringify(myPrefixes)} msg="${textTrimmed.slice(0, 25)}"`))
            }

            let matchedPrefix = myPrefixes.find(p => textTrimmed.toLowerCase().startsWith(p.toLowerCase()))

            // Último recurso: si no pudimos resolver el nombre (prefijos vacíos),
            // aceptamos cualquier "letra/" para que el subbot nunca quede mudo.
            // El log de arriba dice el nombre real para fijarlo bien después.
            if (!matchedPrefix && myPrefixes.length === 0 && /^[a-z0-9]\//i.test(textTrimmed)) {
                matchedPrefix = textTrimmed.slice(0, 2)
            }

            if (!isPrimary) {
                // Sin primacía: prefijo estándar NO es nuestro (lo atiende el primary)
                // y sin nuestro propio prefijo tampoco → fuera.
                if (startsWithStandardPrefix) {
                    return
                }
                if (!matchedPrefix) {
                    return
                }
            } else if (isSubBot && matchedPrefix) {
                // FIX (sub-bot): el sub CON primacía también honra su prefijo propio.
                // Antes el rewrite solo existía para sockets sin primacía y "P/menu"
                // moría en silencio justo cuando el sub era el bot principal del grupo.
            }

            // Reescribimos al formato estándar, limpiando cualquier "/" ":" "#" suelto
            if (matchedPrefix && !startsWithStandardPrefix) {
                const resto = textTrimmed.slice(matchedPrefix.length).replace(/^[\s/:.#!]+/, '')
                if (!resto) return
                m.text = '/' + resto
            }
        }

        // Reescritura de la forma "p/setprimary ..." → "/setprimary ..." para que
        // el dispatcher la encuentre aunque el sub que la iba a atender esté muerto.
        if (mSubPrefix && !/^[/.!:🖤]/.test(textoCrudoCmd)) {
            const restoCmd = textoCrudoCmd.replace(/^[a-z0-9]{1,24}\/setprimary\s*/i, '')
            m.text = '/setprimary' + (restoCmd ? ' ' + restoCmd : '')
        }

        // FIX (sub-bot): la compuerta de arriba solo miraba m.text — un media SIN
        // caption (sticker/foto/video pelado) la saltaba por completo y TODOS los
        // sockets llegaban al loop de plugins: XP y contadores por duplicado, hooks
        // before corridos N veces (el otro bug clásico de principal + sub en el
        // mismo grupo). Un socket sin primacía solo participa si el mensaje trae
        // texto con SU prefijo (el caption cuenta como texto, así que los comandos
        // por caption del sub siguen funcionando).
        if (!isPrimary && !m.text) return

        // [ PERMISOS Y METADATOS DEL GRUPO ]
        // Checamos los rangos: quién es dueño, quién es premium, y si el mensaje es nuestro.
        // Si estamos en un grupo, sacamos la lista de participantes de la caché (o de Baileys si no está)
        // para ver quiénes son los admins y superadmins "Si modificas algo y se daña ya tu sabe, vete al github y modificalo :v".
        // [ OWNER ] vía global.esOwnerJid (config.js): normaliza strings/arrays y
        // resuelve @lid. WhatsApp alterna el sender entre @s.whatsapp.net y @lid y
        // un @lid real jamás coincide con el número de teléfono — con el sender en
        // @lid el owner dejaba de existir para el bot (y con /onlycc activo, el bot
        // ignoraba TODOS sus mensajes). El PN del sender en LID se resuelve en 3
        // capas: key.participantPn → global.lidMap (alimentado por participantPn y
        // por los pares pn↔lid de los participantes) → cache del lidResolver
        // (getUserInfo es SOLO cache local, nunca red en el camino del mensaje).
        const senderPn = String(sender || '').endsWith('@lid')
            ? (m.key?.participantPn || global.lidMap[sender] ||
                global.lidResolver?.getUserInfo?.(sender.split('@')[0])?.jid || '')
            : ''
        const senderPnValido = senderPn && !String(senderPn).endsWith('@lid') ? senderPn : ''
        if (senderPnValido && !global.lidMap[sender]) global.lidMap[sender] = this.decodeJid(senderPnValido)
        const senderPnDigitos = senderPnValido ? parseNum(senderPnValido) : ''

        const esOwnerDelMensaje = global.esOwnerJid(sender) ||
            (!!senderPnDigitos && global.ownerDigitos.includes(senderPnDigitos))
        const isROwner = m.fromMe || esOwnerDelMensaje

        const isOwner = isROwner
        const isPrems = isROwner || global.prems.some(v => {
            const clean = parseNum(v)
            return clean + "@s.whatsapp.net" === sender || clean + "@lid" === sender
        }) || user.premium

        const isOwners = isROwner || parseNum(sender) === parseNum(this.user.jid)

        if (typeof m.text !== "string") m.text = ""
        m.exp += Math.ceil(Math.random() * 10)

        let usedPrefix
        let groupMetadata, participants, userGroup, botGroup

        if (m.isGroup) {
            const now = Date.now()
            const cached = groupMetadataCache.get(mChat)
            if (cached && (now - cached.timestamp) < 15000) {
                groupMetadata = cached.metadata
                participants = cached.participants
            } else {
                groupMetadata = await this.groupMetadata(mChat).catch(() => ({}))
                // FIX LID (admin): cada participante guarda AMBOS jids (pn
                // @s.whatsapp.net y @lid) vía global.normalizaParticipante. Antes solo
                // se comparaba UN jid por persona y en los grupos donde WhatsApp
                // reporta @lid ni el owner ni el PROPIO bot matcheaban (botGroup={} →
                // isBotAdmin=false → "Necesito ser administrador" con el dueño del
                // socket siendo admin de verdad).
                participants = (groupMetadata.participants || []).map(p => global.normalizaParticipante(p))
                groupMetadataCache.set(mChat, { metadata: groupMetadata, participants, timestamp: now })
                // el par pn↔lid de los participantes alimenta el mapa que esOwnerJid consume
                for (const u of participants) if (u.pn && u.lid && !global.lidMap[u.lid]) global.lidMap[u.lid] = u.pn
            }

            userGroup = participants.find(u => global.participanteMatchea(u, sender)) || {}
            botGroup = participants.find(u => global.participanteMatchea(u, this.user.jid) || global.participanteMatchea(u, this.user.lid)) || {}
        } else {
            participants = []
            userGroup = {}
            botGroup = {}
        }

        // userGroup/botGroup ya SON el participante matcheado (con pn y lid
        // normalizados) — el .some repetido sobre groupMetadata crudo sobraba y era
        // la segunda mitad del fallo con @lid.
        const isRAdmin = userGroup?.admin === "superadmin"
        const isAdmin = isRAdmin || userGroup?.admin === "admin"
        const isBotAdmin = botGroup?.admin === "admin" || botGroup?.admin === "superadmin"

        if (!m.isGroup) {
            const cmdPermitidos = /^[./!#]?(restart|update|join|reload|code|qr|jadibot|subbot|ping|estado|status|infobot|help|menu)$/i
            // FIX LID: WhatsApp alterna el JID de un mismo chat privado entre
            // @s.whatsapp.net y @lid — con @lid el remitente no matchea la lista
            // de owners y las respuestas del flujo /r34 morían aquí en silencio.
            // Si el chat tiene una sesión r34 activa (creada por un owner), el
            // mensaje es una respuesta del flujo y NO se corta.
            if (!isOwner && !cmdPermitidos.test(m.text) && isMainBot && !tieneSesionR34(m.chat, m.sender)) return
        }

        // [ EJECUCIÓN DE PLUGINS ]
        // El corazón del bot. Iteramos sobre todos los comandos cargados en memoria.
        // Comprobamos si el texto encaja con algún plugin, validamos si el usuario no está baneado,
        // si el chat permite usar bots, y si tiene el rango necesario (owner, admin, etc).
        // Si pasa todo se le suma la experiencia al usuario y ejecutamos la función del plugin.
        for (const name in global.plugins) {
            const plugin = global.plugins[name]
            if (!plugin || plugin.disabled) continue

            if (typeof plugin.all === "function") {
                await plugin.all.call(this, m, { chatUpdate, user, chat, settings }).catch(e => logPluginError(name + ' (all)', e, this))
                // ANTIBAN: delay fijo → jitter aleatorio (un ritmo idéntico en cada
                // mensaje es huella de automatización)
                await delay(120 + Math.random() * 280)
            }

            if (!opts["restrict"] && plugin.tags?.includes("admin")) continue

            const globalPrefixList = Array.isArray(global.prefix) ? global.prefix : (global.prefix ? [global.prefix] : ['/'])
            const combinedPrefixes = chat.prefix ? [chat.prefix] : globalPrefixList

            const pluginPrefix = plugin.customPrefix || combinedPrefixes || this.prefix || global.prefix
            let match = null

            const strRegex = (str) => {
                if (str instanceof RegExp) return str.source
                return String(str || '').replace(/[|\\{}()[\]^$+*?.]/g, "\\$&")
            }

            if (m.text) {
                const prefixRegex = pluginPrefix instanceof RegExp
                    ? pluginPrefix
                    : new RegExp(`^(${[].concat(pluginPrefix).filter(Boolean).map(p => strRegex(p)).join('|')})`)

                const execResult = prefixRegex.exec(m.text)
                if (execResult) match = [execResult, prefixRegex]
            }

            if (typeof plugin.before === "function") {
                // FIX: si un hook before() lanzaba, se abortaba TODO el procesamiento
                // del mensaje (ningún otro plugin corría). Ahora el error queda aislado.
                try {
                    if (await plugin.before.call(this, m, { match, conn: this, participants, groupMetadata, userGroup, botGroup, isROwner, isOwner, isRAdmin, isAdmin, isBotAdmin, isPrems, chatUpdate, user, chat, settings })) continue
                } catch (e) {
                    console.error(`[PLUGIN] Error en before() de ${name}:`, e)
                }
            }

            if (typeof plugin !== "function" || !match) continue

            // FIX: match = [execResult, regex] — match[0] es el RESULTADO DE EXEC (un array
            // ['/', grupo1, ..., index, input]), NO el prefijo. El prefijo como STRING es
            // match[0][0] (coincidencia completa: "/", "//" o "💙" enteros, nunca medio emoji).
            // Antes se asignaba el array entero: usedPrefix.length daba el nº de elementos del
            // array (no el largo del prefijo), el comando se cortaba mal y el menú renderizaba
            // el array como "/,/,/". Con esto usedPrefix vuelve a ser un string correcto.
            usedPrefix = match[0][0]
            const noPrefix = m.text.slice(usedPrefix.length).trim()
            let [command, ...args] = noPrefix.split(/\s+/).filter(v => v)
            command = (command || "").toLowerCase()

            const isAccept = plugin.command instanceof RegExp ? plugin.command.test(command) :
                Array.isArray(plugin.command) ? plugin.command.some(cmd => cmd instanceof RegExp ? cmd.test(command) : cmd === command) :
                plugin.command === command

            global.comando = command
            if (/^(NJX-|BAE5|B24E)/.test(m.id)) return
            if (!isAccept) continue

            m.plugin = name
            user.commands = (user.commands || 0) + 1

            if (chat.isBanned && !isAdmin && !isROwner && name !== "group-banchat.js") {
                await m.reply(global.msg.aviso.replace('${botname}', global.botname).replace('${usedPrefix}', usedPrefix))
                return
            }

            if (user.banned && !isROwner) {
                m.reply(global.msg.mensaje.replace('${bannedReason}', user.bannedReason))
                return
            }

            // FIX (modos callados): los gates de self/modoadmin/onlycc antes se
            // comían el comando sin decir NADA — el owner no sabía por qué "el bot
            // no hace caso". Ahora AVISAN qué modo está activo y cómo se quita.
            // Los notices van DESPUÉS de isAccept para no responder a mensajes
            // que ni siquiera son comandos.
            if (!isOwners && settings.self) {
                return m.reply(`🚧 El bot está en *modo self* — solo el dueño puede usar comandos.\n> El dueño lo apaga con *${usedPrefix}self off*`)
            }

            if (!isOwners && !m.chat.endsWith('g.us') && !/code|p|ping|qr|estado|status|infobot|botinfo|report|reportar|invite|join|logout|suggest|help|menu/gim.test(m.text)) {
                return m.reply(`🚧 En privados solo mi owner usa todos los comandos — tú puedes usar los básicos: */menu*, */ping*, */qr*, */code*...`)
            }

            const wa = plugin.botAdmin || plugin.admin || plugin.group || plugin.command
            if (chat.modoadmin && !isOwner && m.isGroup && !isAdmin && wa) {
                return m.reply(`🚧 El *modo admin* está activo en este grupo — solo los admins pueden usar comandos.\n> Un admin lo apaga con *${usedPrefix}onlyadmin off*`)
            }

            // onlycc: global.opts (inmediato) O la db (settings.onlycc, persistente).
            // Antes solo se leía global.opts, que index.js reconstruye en cada arranque.
            if ((global.opts['onlycc'] || settings?.onlycc) && !isROwner && !isOwners) {
                return m.reply(`🚧 El bot está en *modo solo creador* (onlycc) — nadie más puede usar comandos.\n> El owner lo apaga con *${usedPrefix}onlycc off*`)
            }

            const fail = plugin.fail || global.dfail
            if ((plugin.rowner || plugin.owner) && !isOwner) { fail("owner", m, this); continue }
            if (plugin.premium && !isPrems) { fail("premium", m, this); continue }
            // FIX OWNER: los dueños del bot no pueden chocar con las puertas de
            // grupo/admin — si no, el propio creador recibía "solo admins"/"solo
            // grupos" al intentar /bot off o /onlyadmin on (no puede cambiar SU
            // configuración). Los no-owner siguen pasando por dfail como siempre.
            if (plugin.group && !m.isGroup && !isOwner) { fail("group", m, this); continue }
            if (plugin.botAdmin && !isBotAdmin) { fail("botAdmin", m, this); continue }
            if (plugin.admin && !isAdmin && !isOwner) { fail("admin", m, this); continue }
            if (plugin.private && m.isGroup) { fail("private", m, this); continue }

            m.isCommand = true
            m.exp += plugin.exp ? parseInt(plugin.exp) : 10

            // ANTIBAN: visto ✓✓ únicamente a comandos en GRUPOS que el bot va a atender
            // (markSeen descarta privados/estados/canales); corre en paralelo, no frena la respuesta
            global.__antiban?.markSeen?.(this, m)

            // ── ANTIBAN: control anti-flood y cuarentena de plugins ──
            // 1) Rate limit por usuario+chat: si el mismo usuario machaca comandos
            //    más rápido de lo humano, el bot SOLO reacciona con ⏳ (sin texto:
            //    menos mensajes del bot = menos señal para WhatsApp) y no ejecuta.
            //    Owners y premium nunca se limitan.
            // 2) Circuit breaker: si un plugin está crasheando en ráfaga, entra en
            //    cuarentena temporal en vez de tumbar el proceso con errores.
            const ab = global.__antiban
            if (ab && typeof ab.checkCommand === "function") {
                const gate = ab.checkCommand(m, { isROwner, isPrems })
                if (!gate.ok) {
                    try { await m.react('⏳') } catch { }
                    return
                }
                if (ab.isQuarantined(name)) {
                    console.error(`[ANTIBAN] Plugin "${name}" en cuarentena — comando "${command}" ignorado`)
                    return
                }
            }
            // ── COOLDOWN por comando+chat (lib/cooldown.js): comandos pesados
            // (r34 y familia) no se pueden repetir en el mismo chat antes de X
            // segundos. Owners y premium pasan; tiempos configurables en el mapa. ──
            const cd = checkCooldown(command, m.chat, { isROwner, isOwner, isPrems })
            if (!cd.ok) {
                return m.reply(`ꕤ Frenita~ *${usedPrefix}${command}* se usó hace ratito en este chat.\n> Espera *${cd.restan}s* para volver a usarlo.`)
            }

            // FIX: se añadieron sender y quoted, que varios plugins esperan recibir
            // (ej: main-menu usa sender y crasheaba si el mensaje no traía pushName).
            const extra = { match, usedPrefix, noPrefix, args, command, text: args.join(" "), conn: this, sender: m.sender, quoted: m.quoted || null, participants, groupMetadata, userGroup, botGroup, isROwner, isOwner, isRAdmin, isAdmin, isBotAdmin, isPrems, chatUpdate, user, chat, settings }

            try {
                await plugin.call(this, m, extra)
                // ANTIBAN: hueco entre envíos — 100ms en normal; en saturación vuelve al peak (350-900ms)
                await (global.__antiban?.sendGap?.() ?? delay(100))
            } catch (err) {
                // ANTIBAN: el breaker cuenta los errores por plugin; con demasiados
                // en ventana corta, el plugin entra en cuarentena y se avisa al owner
                try { global.__antiban?.reportCommandResult?.(name, err) } catch { }
                logPluginError(name, err, this)
            } finally {
                if (typeof plugin.after === "function") {
                    try { await plugin.after.call(this, m, extra) } catch (e) { logPluginError(name + ' (after)', e, this) }
                }
            }
            break
        }
    } catch (err) {
        console.error(err)
    } finally {
        if (m?.sender && global.db.data.users[m.sender]) {
            global.db.data.users[m.sender].exp += m.exp || 0
        }
        if (!opts["noprint"]) {
            import("../lib/print.js").then(ptr => ptr.default(m, this)).catch(() => null)
        }
    }
}

global.dfail = (type, m, conn) => {
    const msg = global.msg[type]
    if (msg) return conn.reply(m.chat, msg.replace('${comando}', global.comando), m).then(_ => m.react('✖️'))
}
