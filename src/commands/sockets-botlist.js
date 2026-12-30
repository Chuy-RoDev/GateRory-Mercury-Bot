import ws from "ws"

// FIX (bug del dueño): "/bots no saca el subbot, solo sale principal 1".
// Causas reales:
//   1. El matching era por JID EXACTO contra participantes que en grupos LID
//      llegan como @lid — el PN del sub jamás matcheaba (y el jid del
//      principal traía el sufijo de dispositivo ":5", tampoco matcheaba).
//   2. El filtro de vivos usaba readyState !== CLOSED, que deja pasar sockets
//      en CLOSING (medio muertos).
// Ahora todo se compara por DÍGITOS contra TODOS los formatos de cada bot
// (pn, lid, id con :device) y de cada participante (id/jid/pn/lid).

const digitosDe = (v) => {
    const s = Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '')
    return s.split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
}

function botsActivos() {
    // principal de fábrica
    const main = global.conn
    const mainDigitos = new Set()
    for (const v of [main?.user?.id, main?.user?.jid, main?.user?.lid]) {
        const d = digitosDe(v)
        if (d) mainDigitos.add(d)
    }

    // sub-bots: vivos de verdad (ws ABIERTO o conectando)
    const subs = (global.conns ?? [])
        .filter(c => {
            if (!c?.sock) return false
            const rs = c.sock.ws?.socket?.readyState ?? c.sock.ws?.readyState
            return rs === undefined || rs === ws.OPEN || rs === ws.CONNECTING
        })
        .map(c => {
            const digitos = new Set()
            for (const v of [c.jid, c.subId, c.sock?.user?.id, c.sock?.user?.jid, c.sock?.user?.lid]) {
                const d = digitosDe(v)
                if (d) digitos.add(d)
            }
            return { digitos, nombre: c.name || c.sock?.user?.name || 'Sub-Bot' }
        })
        .filter(s => s.digitos.size > 0)

    return { mainDigitos, subs, hayPrincipal: mainDigitos.size > 0 }
}

// ¿Está el bot (por sus dígitos, en cualquier formato) entre los participantes?
const estaEnGrupo = (digSet, participants) => (participants || []).some(p => {
    for (const f of [p?.id, p?.jid, p?.pn, p?.lid]) {
        const d = digitosDe(f)
        if (d && digSet.has(d)) return true
    }
    return false
})

const handler = async (m, { conn, command, usedPrefix, participants }) => {
    const rcanal = { contextInfo: { mentionedJid: [] } }

    try {
        const { mainDigitos, subs, hayPrincipal } = botsActivos()

        // en este grupo: principal + subs que sean miembros
        const enGrupo = []
        if (hayPrincipal && estaEnGrupo(mainDigitos, participants)) enGrupo.push({ digitos: mainDigitos, esPrincipal: true })
        for (const s of subs) {
            if (estaEnGrupo(s.digitos, participants)) enGrupo.push({ digitos: s.digitos, esPrincipal: false })
        }

        const botsGroupText = enGrupo.length > 0
            ? enGrupo.map(b => {
                const mention = [...b.digitos][0]
                return `@${mention}\n> Bot: ${b.esPrincipal ? 'Principal' : 'Sub-Bot'}`
            }).join("\n\n")
            : `✧ No hay bots activos en este grupo`

        const message = `*「 ✦ 」 Lista de bots activos*

❀ Principal: *${hayPrincipal ? 1 : 0}*
✿ Subs: *${subs.length}*

❏ En este grupo: *${enGrupo.length}* bots
${botsGroupText}`

        rcanal.contextInfo.mentionedJid = enGrupo.map(b => `${[...b.digitos][0]}@s.whatsapp.net`)

        await conn.sendMessage(m.chat, { text: message, ...rcanal }, { quoted: m })

    } catch (error) {
        m.reply(`⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${error.message}`)
    }
}

handler.tags = ["serbot"]
handler.help = ["botlist"]
handler.command = ["botlist", "listbots", "listbot", "bots", "sockets", "socket"]

export default handler
