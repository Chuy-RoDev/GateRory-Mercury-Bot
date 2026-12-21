// ── ANTIRAID — protección contra promociones hostiles ──────────────────────
// Spec del owner (su idea original para Claude):
//  1) Si un admin le da admin a un miembro que lleva MENOS de X tiempo en el
//     grupo (típico de raids: promueven a alguien recién añadido), el nuevo
//     admin queda EN VIGILANCIA y se alerta mencionando a todos los admins.
//  2) Si ese admin vigilado le quita el admin a alguien, el antiraid le quita
//     el admin a ÉL y a QUIEN LO PROMOVIÓ, automáticamente, y menciona a todos
//     los admins para que confirmen si fue un falso positivo o actuó bien.
//
// Los eventos de participants NO pasan por el handler de mensajes: este módulo
// se engancha directo a conn.ev.on('group-participants.update') desde main.js
// (y sockets-serbot.js). El toggle vive en src/commands/group-antiraid.js
// (/antiraid on [horas] / off / estado). Ventana configurable por grupo,
// default 24 h. Todo el estado va en la db (sobrevive reinicios):
//   chat.antiraidJoin  = { jid: tsIngreso }
//   chat.antiraidWatch = { jid: { promotor, ts } }
//   chat.antiRaidTime  = horas de la ventana

const HORA = 3600000
// el registro de ingresos solo sirve para la ventana de vigilancia: se poda a 7 días
const MAX_REGISTRO_INGRESO = 7 * 24 * HORA

const digitos = j => String(j || '').replace(/\D/g, '')

// El bot puede aparecer como @s.whatsapp.net o como @lid — se comparan ambas formas
function esElPropioBot(conn, jid) {
    const d = digitos(jid)
    if (!d) return false
    return [conn?.user?.jid, conn?.user?.lid].some(u => u && digitos(u) === d)
}

// Quita del mapa las entradas más viejas que edadMaxMs (valores: número o { ts })
function podar(mapa, edadMaxMs) {
    const corte = Date.now() - edadMaxMs
    for (const k of Object.keys(mapa)) {
        const v = mapa[k]
        const ts = typeof v === 'number' ? v : v?.ts
        if (typeof ts === 'number' && ts < corte) delete mapa[k]
    }
}

// arma el payload de menciones sin duplicar jids
function armarMenciones(texto, ids) {
    const vistas = new Set(), lista = []
    for (const j of ids) {
        const d = digitos(j)
        if (d && !vistas.has(d)) { vistas.add(d); lista.push(j) }
    }
    return { text: texto, mentions: lista }
}

// busca al participante por cualquiera de sus formas de jid (pn / lid / id)
function hallarPart(parts, jid) {
    const d = digitos(jid)
    if (!d) return null
    return parts.find(p => [p.jid, p.id, p.lid].some(x => digitos(x) === d)) || null
}

export function crearAntiraidHandler(conn) {
    return async ({ id, participants, action, author, authorPn }) => {
        try {
            if (!id || !String(id).endsWith('@g.us')) return
            if (!Array.isArray(participants) || !participants.length) return
            const db = global.db
            if (!db?.data?.chats) return
            let chat = db.data.chats[id]
            if (!chat) chat = db.data.chats[id] = {}
            if (!chat.antiRaid) return

            const meta = await conn.groupMetadata(id)
            const parts = meta?.participants || []
            const ahora = Date.now()
            const horas = Number(chat.antiRaidTime) > 0 ? Number(chat.antiRaidTime) : 24
            const ventanaMs = horas * HORA
            if (!chat.antiraidJoin) chat.antiraidJoin = {}
            if (!chat.antiraidWatch) chat.antiraidWatch = {}
            const actor = author || authorPn || null

            // ── ALTA: registrar el momento de ingreso de cada nuevo miembro ──
            if (action === 'add') {
                for (const p of participants) chat.antiraidJoin[p] = ahora
                podar(chat.antiraidJoin, MAX_REGISTRO_INGRESO)
                await global.db.write?.()
                return
            }

            // ── PROMOTE: ¿le dieron admin a un recién llegado? → vigilancia ──
            if (action === 'promote') {
                podar(chat.antiraidWatch, ventanaMs)
                // acciones hechas POR el bot (comandos /promover, /quitarpoder)
                // ya pasaron sus propias validaciones de admin: no son raid
                if (esElPropioBot(conn, actor)) return
                const vigilados = []
                for (const nuevo of participants) {
                    if (esElPropioBot(conn, nuevo)) continue
                    const tsIngreso = chat.antiraidJoin[nuevo]
                    // sin registro de ingreso (entró antes de que el bot llegara,
                    // o el registro se podó): no acusar — cero falsos positivos
                    if (!tsIngreso) continue
                    if (ahora - tsIngreso >= ventanaMs) continue
                    chat.antiraidWatch[nuevo] = { promotor: actor, ts: ahora }
                    vigilados.push(nuevo)
                }
                if (!vigilados.length) return
                const admins = parts.filter(p => p.admin).map(p => p.jid || p.id)
                const ids = [...admins, actor, ...vigilados].filter(Boolean)
                const linkear = j => j ? '@' + digitos(j) : 'un admin'
                const cuerpo = vigilados.map(v => `• ${linkear(actor)} le dio admin a ${linkear(v)}, que lleva *menos de ${horas} h* en el grupo`).join('\n')
                await conn.sendMessage(id, armarMenciones(
                    `🛡️ *ANTIRAID* — vigilancia activada\n\n⚠️ ${cuerpo}\n\n👀 Quedan *bajo vigilancia*: si le quitan el admin a alguien, se le quitará el admin a ellos y a quien los promovió, automáticamente.\n\n👮 Admins: confirmen si fue una acción legítima.`,
                    ids))
                await global.db.write?.()
                return
            }

            // ── DEMOTE: ¿el vigilado abusó quitando admin? → castigo en cadena ──
            if (action === 'demote') {
                if (!actor || esElPropioBot(conn, actor)) return
                const key = Object.keys(chat.antiraidWatch).find(k => digitos(k) === digitos(actor))
                if (!key) return
                const entrada = chat.antiraidWatch[key]
                const victima = participants[0]

                // targets: el vigilado + quien lo promovió (solo si sigue siendo admin aquí)
                const objetivos = []
                for (const t of [actor, entrada?.promotor]) {
                    if (!t) continue
                    const p = hallarPart(parts, t)
                    if (p && p.admin && !objetivos.some(o => digitos(o) === digitos(p.id))) objetivos.push(p.id)
                }
                const botEsAdmin = !!parts.find(p => [p.jid, p.id, p.lid].some(x => esElPropioBot(conn, x)) && p.admin)
                let nota = ''
                if (!botEsAdmin) {
                    nota = '\n\n⚠️ El bot no es admin en este grupo: no pudo actuar automáticamente.'
                } else if (objetivos.length) {
                    try {
                        await conn.groupParticipantsUpdate(id, objetivos, 'demote')
                    } catch (e) {
                        nota = `\n\n⚠️ No se pudo quitar los rangos automáticamente (${e?.message || 'error'}).`
                    }
                }
                delete chat.antiraidWatch[key]
                const admins = parts.filter(p => p.admin).map(p => p.jid || p.id)
                const ids = [...admins, actor, entrada?.promotor, victima].filter(Boolean)
                const linkear = j => j ? '@' + digitos(j) : 'alguien'
                await conn.sendMessage(id, armarMenciones(
                    `🛡️ *ANTIRAID* — 🚨 acción automática\n\n${linkear(actor)} (admin bajo vigilancia) le quitó el admin a ${linkear(victima)}.\n\n⚔️${objetivos.length ? ' Se le quitó el admin a ' + objetivos.map(o => '@' + digitos(o)).join(' y a ') + '.' : ' Nadie quedó por quitar (ya no tenían admin aquí).'}${nota}\n\n👮 Admins: si fue un falso positivo o la actuación fue correcta, restauren los rangos manualmente.`,
                    ids))
                await global.db.write?.()
            }
        } catch (e) {
            console.error('[ANTIRAID] error:', e?.message || e)
        }
    }
}
