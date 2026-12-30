// ── /ttt (Gato / Tic-Tac-Toe) — adaptado de Megumin-Bot-MD (cmds/economy/ttt.ts) ──
// Reto: /ttt @usuario (o solo /ttt contra el bot). Se juega mandando el
// NÚMERO de casilla (1-9) y el tablero se EDITA en vivo.
//   1 | 2 | 3
//   4 | 5 | 6
//   7 | 8 | 9
// Bot con minimax completo (3x3: juego perfecto — si no pierdes, empatas).
// Premio: +2000 monedas al ganador, -500 al perdedor (vs bot solo arriesgas tú).
const MARCAS = { p1: '❌', p2: '⭕', bot: '⭕' }
const VACIO = '➖'
const LINEAS = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
const PREMIO = 2000
const CASTIGO = 500
const COOLDOWN_MS = 10 * 60 * 1000
const RETO_EXPIRA_MS = 60 * 1000

if (!global.__tttSesiones) global.__tttSesiones = new Map()

const ganaT3 = (t, marca) => LINEAS.some(([a, b, c]) => t[a] === marca && t[b] === marca && t[c] === marca)
const tableroLlenoT3 = (t) => t.every(c => c !== VACIO)
const renderT3 = (t) =>
    `${t[0]} ${t[1]} ${t[2]}\n${t[3]} ${t[4]} ${t[5]}\n${t[6]} ${t[7]} ${t[8]}`

// minimax 3x3: juego perfecto
const mini = (t, profundidad, miMarca, suMarca, miTurno) => {
    if (ganaT3(t, miMarca)) return { score: 10 - profundidad }
    if (ganaT3(t, suMarca)) return { score: profundidad - 10 }
    if (tableroLlenoT3(t)) return { score: 0 }
    let mejor = { score: miTurno ? -Infinity : Infinity, idx: -1 }
    for (let i = 0; i < 9; i++) {
        if (t[i] !== VACIO) continue
        t[i] = miTurno ? miMarca : suMarca
        const { score } = mini(t, profundidad + 1, miMarca, suMarca, !miTurno)
        t[i] = VACIO
        if (miTurno ? score > mejor.score : score < mejor.score) mejor = { score, idx: i }
    }
    return mejor
}
const jugadaBotT3 = (t) => {
    // primer tiro del bot: esquina o centro al azar (minimax igual vale, pero así varía)
    if (t.filter(c => c === VACIO).length === 9) return [0, 2, 4, 6, 8][Math.floor(Math.random() * 5)]
    return mini([...t], 0, MARCAS.bot, MARCAS.p1, true).idx
}

const usuarioDe = (jid) => (global.db.data.users[jid] = global.db.data.users[jid] || {})
const tag = (jid) => `@${jid.split('@')[0]}`

const construirMensajeT3 = (s) => {
    const esBot = s.p2 === s.botId
    const t2 = esBot ? '🤖 Bot' : tag(s.p2)
    const turno = s.turn === s.p1 ? tag(s.p1) : t2
    const marca = s.turn === s.p1 ? MARCAS.p1 : MARCAS.p2
    return `❌⭕ *GATO (Tres en línea)*\n\n${renderT3(s.board)}\n\n🎯 ${tag(s.p1)} ${MARCAS.p1} vs ${t2} ${MARCAS.p2}\n\n${marca} Turno de *${turno}*\nManda el número de casilla (1-9)\n\n> *${s.usedPrefix}tttcancelar* — abandonar`
}

async function terminarT3(conn, s, ganador) {
    const ganaBot = ganador === s.botId
    let texto = `❌⭕ *FIN DEL GATO*\n\n${renderT3(s.board)}\n\n`
    const currency = (global.getUserCurrency?.(s.p1)) || global.currency || 'monedas'
    if (!ganador) texto += `🤝 *¡Empate!* Nadie gana monedas.`
    else if (ganaBot) {
        const u = usuarioDe(s.p1)
        u.coin = Math.max(0, (u.coin || 0) - CASTIGO)
        texto += `🤖 *¡El bot gana!* Le ganaste la revancha cuando quieras.\n📉 -${CASTIGO.toLocaleString('es')} ${currency}`
    } else {
        const g = usuarioDe(ganador)
        g.coin = (g.coin || 0) + PREMIO
        texto += `🏆 *¡${tag(ganador)} gana!*\n💰 +${PREMIO.toLocaleString('es')} ${currency}`
        const perdedor = ganador === s.p1 ? s.p2 : s.p1
        if (perdedor !== s.botId) {
            const p = usuarioDe(perdedor)
            p.coin = Math.max(0, (p.coin || 0) - CASTIGO)
            texto += `\n📉 ${tag(perdedor)} pierde ${CASTIGO.toLocaleString('es')} ${currency}`
        }
    }
    try { clearTimeout(s.timeout) } catch { }
    global.__tttSesiones.delete(s.id)
    await global.db.write().catch(() => { })
    await conn.sendMessage(s.chat, { text: texto, mentions: [s.p1, s.p2], ...(s.lastMsg ? { edit: s.lastMsg } : {}) }).catch(() => { })
}

async function turnoBotT3(conn, s) {
    await new Promise(r => setTimeout(r, 1000))
    const idx = jugadaBotT3([...s.board])
    if (idx < 0) return terminarT3(conn, s, null)
    s.board[idx] = MARCAS.bot
    if (ganaT3(s.board, MARCAS.bot)) return terminarT3(conn, s, s.botId)
    if (tableroLlenoT3(s.board)) return terminarT3(conn, s, null)
    s.turn = s.p1
    await conn.sendMessage(s.chat, { text: construirMensajeT3(s), mentions: [s.p1], edit: s.lastMsg }).catch(() => { })
}

// ── jugadas: números sueltos (1-9) del jugador en turno ──
export async function before(m, { conn }) {
    if (!m.text || !global.__tttSesiones?.size) return
    // un comando con números NO es jugada — solo números sueltos
    if (/^[/.!:🖤]/.test(m.text.trim())) return
    const s = [...global.__tttSesiones.values()].find(x => x.chat === m.chat && x.state === 'PLAYING' && (x.p1 === m.sender || x.p2 === m.sender))
    if (!s || s.turn !== m.sender) return
    const input = m.text.trim()
    if (!/^\d$/.test(input)) return
    const idx = parseInt(input, 10) - 1
    if (idx < 0 || idx > 8) return
    if (s.board[idx] !== VACIO) {
        return conn.sendMessage(m.chat, { text: '⚠️ Esa casilla ya está ocupada — elige otra.' }, { quoted: m })
    }
    s.board[idx] = MARCAS.p1
    if (ganaT3(s.board, MARCAS.p1)) return terminarT3(conn, s, s.p1)
    if (tableroLlenoT3(s.board)) return terminarT3(conn, s, null)
    s.turn = s.turn === s.p1 ? s.p2 : s.p1
    await conn.sendMessage(m.chat, { text: construirMensajeT3(s), mentions: [s.p1, s.p2], edit: s.lastMsg }).catch(() => { })
    if (s.turn === s.botId) await turnoBotT3(conn, s)
}

let handler = async (m, { conn, usedPrefix, command }) => {
    const ctxErr = (global.rcanalx || {})
    const ctxWarn = (global.rcanalw || {})

    if (m.isGroup && !global.db.data.chats[m.chat]?.economy) {
        return conn.reply(m.chat, 'ꕤ Los comandos de *Economía* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con:\n» *' + usedPrefix + 'economy on*', m, ctxWarn)
    }

    const botId = conn.user.id.split(':')[0] + '@s.whatsapp.net'
    const user = usuarioDe(m.sender)

    if (/^(tttcancelar|gatoCancelar|gatocancelar)$/.test(command)) {
        const s = [...global.__tttSesiones.values()].find(x => x.chat === m.chat && (x.p1 === m.sender || x.p2 === m.sender))
        if (!s) return conn.reply(m.chat, 'ꕤ No tienes ninguna partida en curso.', m, ctxWarn)
        try { clearTimeout(s.timeout) } catch { }
        global.__tttSesiones.delete(s.id)
        return conn.sendMessage(m.chat, { text: `🚫 ${tag(m.sender)} abandonó la partida.`, mentions: [m.sender] })
    }

    if (/^(aceptarttt|acceptttt)$/.test(command)) {
        const s = [...global.__tttSesiones.values()].find(x => x.chat === m.chat && x.p2 === m.sender && x.state === 'WAITING')
        if (!s) return conn.reply(m.chat, 'ꕤ No tienes ningún reto pendiente.', m, ctxWarn)
        try { clearTimeout(s.timeout) } catch { }
        s.state = 'PLAYING'
        const msg = await conn.sendMessage(m.chat, { text: construirMensajeT3(s), mentions: [s.p1, s.p2] })
        s.lastMsg = msg?.key
        global.__tttSesiones.set(s.id, s)
        return
    }

    const enJuego = [...global.__tttSesiones.values()].find(x => x.chat === m.chat && (x.p1 === m.sender || x.p2 === m.sender))
    if (enJuego) {
        return conn.reply(m.chat, `ꕤ Ya tienes una partida en curso.\n> Manda el número de casilla o *${usedPrefix}tttcancelar* para abandonar.`, m, ctxWarn)
    }

    const restante = (user.tttCooldown || 0) - Date.now()
    if (restante > 0) {
        const min = Math.ceil(restante / 60000)
        return conn.reply(m.chat, `ꕤ Debes esperar *${min} minuto${min !== 1 ? 's' : ''}* para jugar de nuevo.`, m, ctxWarn)
    }

    let mencion = []
    try {
        const res = await m.mentionedJid
        if (Array.isArray(res)) mencion = res.filter(Boolean)
    } catch { }
    let rival = mencion[0] || m.quoted?.sender || null
    if (!rival || rival === m.sender) rival = botId

    if (rival !== botId) {
        const ocupado = [...global.__tttSesiones.values()].find(x => x.chat === m.chat && (x.p1 === rival || x.p2 === rival))
        if (ocupado) return conn.reply(m.chat, 'ꕤ Ese usuario ya está en una partida.', m, ctxErr)
    }

    user.tttCooldown = Date.now() + COOLDOWN_MS

    const id = `ttt-${Date.now()}`
    const s = {
        id, chat: m.chat, p1: m.sender, p2: rival, botId,
        turn: m.sender, state: rival === botId ? 'PLAYING' : 'WAITING',
        board: Array(9).fill(VACIO), usedPrefix, lastMsg: null, timeout: null
    }
    global.__tttSesiones.set(id, s)

    if (rival === botId) {
        const msg = await conn.sendMessage(m.chat, { text: construirMensajeT3(s), mentions: [m.sender] }, { quoted: m })
        s.lastMsg = msg?.key
    } else {
        s.timeout = setTimeout(() => {
            if (global.__tttSesiones.has(id)) {
                global.__tttSesiones.delete(id)
                conn.sendMessage(m.chat, { text: `⏰ El reto de ${tag(s.p1)} a ${tag(s.p2)} expiró sin respuesta.`, mentions: [s.p1, s.p2] }).catch(() => { })
            }
        }, RETO_EXPIRA_MS)
        await conn.sendMessage(m.chat, {
            text: `❌⭕ *¡RETO DE GATO!*\n\n🎯 ${tag(m.sender)} reta a ${tag(rival)}\n\n${tag(rival)}, tienes *1 minuto* para responder.\n\n> *${usedPrefix}aceptarttt* para aceptar`,
            mentions: [m.sender, rival]
        }, { quoted: m })
    }
}

handler.help = ['ttt', 'gato', 'aceptarttt', 'tttcancelar']
handler.tags = ['rpg']
handler.command = ['ttt', 'gato', 'tictactoe', 'tttcancelar', 'gatocancelar', 'aceptarttt', 'acceptttt']

export default handler
