// ── /c4 (Conecta 4) — adaptado de Megumin-Bot-MD (cmds/economy/conecta4.ts + conecta4-2.ts) ──
// Reto: /c4 @usuario (o solo /c4 para jugar contra el bot).
// Se juega mandando el NÚMERO de columna (1-7); el tablero se EDITA en vivo.
// Bot con minimax (profundidad 5, poda alfa-beta) — no es fácil de ganar.
// Premio: +3000 monedas al ganador; -1000 al perdedor (contra el bot solo
// arriesgas tú). Empate: nada. Cooldown de 10 min por jugador.
const ROWS = 6
const COLS = 7
const NUM_EMOJI = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣']
const EMPTY = '⬛'
const DISCS = { p1: '🔴', p2: '🟡', bot: '🟡' }
const PREMIO = 3000
const CASTIGO = 1000
const COOLDOWN_MS = 10 * 60 * 1000
const RETO_EXPIRA_MS = 60 * 1000

if (!global.__c4Sesiones) global.__c4Sesiones = new Map()

const toNumEmoji = (n) => String(n).split('').map(d => NUM_EMOJI[parseInt(d)]).join('')
const crearTablero = () => Array.from({ length: ROWS }, () => Array(COLS).fill(EMPTY))
const soltar = (tablero, col, disco) => {
    for (let r = ROWS - 1; r >= 0; r--) if (tablero[r][col] === EMPTY) { tablero[r][col] = disco; return r }
    return -1
}
const colLlena = (t, c) => t[0][c] !== EMPTY
const tableroLleno = (t) => t[0].every(c => c !== EMPTY)
const gana = (t, d) => {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c <= COLS - 4; c++) if ([0, 1, 2, 3].every(i => t[r][c + i] === d)) return true
    for (let r = 0; r <= ROWS - 4; r++) for (let c = 0; c < COLS; c++) if ([0, 1, 2, 3].every(i => t[r + i][c] === d)) return true
    for (let r = 0; r <= ROWS - 4; r++) for (let c = 0; c <= COLS - 4; c++) if ([0, 1, 2, 3].every(i => t[r + i][c + i] === d)) return true
    for (let r = 0; r <= ROWS - 4; r++) for (let c = 3; c < COLS; c++) if ([0, 1, 2, 3].every(i => t[r + i][c - i] === d)) return true
    return false
}
const render = (t) => Array.from({ length: COLS }, (_, i) => toNumEmoji(i + 1)).join('') + '\n' + t.map(f => f.join('')).join('\n')

// ── IA: minimax con poda alfa-beta (del original, tal cual) ──
const puntosVentana = (v, d, o) => {
    const mios = v.filter(c => c === d).length
    const suyos = v.filter(c => c === o).length
    const vacios = v.filter(c => c === EMPTY).length
    if (mios === 4) return 100
    if (mios === 3 && vacios === 1) return 5
    if (mios === 2 && vacios === 2) return 2
    if (suyos === 3 && vacios === 1) return -4
    return 0
}
const puntosTablero = (t, d, o) => {
    let s = 0
    const centro = t.map(f => f[Math.floor(COLS / 2)])
    s += centro.filter(c => c === d).length * 3
    for (let r = 0; r < ROWS; r++) for (let c = 0; c <= COLS - 4; c++) s += puntosVentana([0, 1, 2, 3].map(i => t[r][c + i]), d, o)
    for (let c = 0; c < COLS; c++) for (let r = 0; r <= ROWS - 4; r++) s += puntosVentana([0, 1, 2, 3].map(i => t[r + i][c]), d, o)
    for (let r = 0; r <= ROWS - 4; r++) for (let c = 0; c <= COLS - 4; c++) s += puntosVentana([0, 1, 2, 3].map(i => t[r + i][c + i]), d, o)
    for (let r = 0; r <= ROWS - 4; r++) for (let c = 3; c < COLS; c++) s += puntosVentana([0, 1, 2, 3].map(i => t[r + i][c - i]), d, o)
    return s
}
const minimax = (t, profundidad, alfa, beta, maximizando, dBot, dJug) => {
    const validas = Array.from({ length: COLS }, (_, i) => i).filter(c => !colLlena(t, c))
    if (gana(t, dBot)) return { score: 100000 + profundidad, col: -1 }
    if (gana(t, dJug)) return { score: -100000 - profundidad, col: -1 }
    if (tableroLleno(t) || profundidad === 0) return { score: puntosTablero(t, dBot, dJug), col: -1 }
    let mejorCol = validas[Math.floor(validas.length / 2)]
    if (maximizando) {
        let mejor = -Infinity
        for (const col of validas) {
            const copia = t.map(f => [...f])
            soltar(copia, col, dBot)
            const { score } = minimax(copia, profundidad - 1, alfa, beta, false, dBot, dJug)
            if (score > mejor) { mejor = score; mejorCol = col }
            alfa = Math.max(alfa, mejor)
            if (alfa >= beta) break
        }
        return { score: mejor, col: mejorCol }
    }
    let mejor = Infinity
    for (const col of validas) {
        const copia = t.map(f => [...f])
        soltar(copia, col, dJug)
        const { score } = minimax(copia, profundidad - 1, alfa, beta, true, dBot, dJug)
        if (score < mejor) { mejor = score; mejorCol = col }
        beta = Math.min(beta, mejor)
        if (alfa >= beta) break
    }
    return { score: mejor, col: mejorCol }
}
const jugadaBot = (t) => {
    const { col } = minimax(t, 5, -Infinity, Infinity, true, DISCS.bot, DISCS.p1)
    return col === -1 ? Array.from({ length: COLS }, (_, i) => i).filter(c => !colLlena(t, c))[0] : col
}

const construirMensaje = (s) => {
    const esBot = s.p2 === s.botId
    const t1 = `@${s.p1.split('@')[0]}`
    const t2 = esBot ? '🤖 Bot' : `@${s.p2.split('@')[0]}`
    const turno = s.turn === s.p1 ? t1 : t2
    const disco = s.turn === s.p1 ? DISCS.p1 : DISCS.p2
    return `🔴🟡 *CONECTA 4*\n\n${render(s.board)}\n\n🏅 ${t1} ${DISCS.p1} vs ${t2} ${DISCS.p2}\n\n${disco} Turno de *${turno}*\nManda el número de columna (1-${COLS})\n\n> *${s.usedPrefix}c4cancelar* — abandonar`
}

const monedasDe = (jid) => (global.db.data.users[jid] = global.db.data.users[jid] || {})
const tag = (jid) => `@${jid.split('@')[0]}`

async function terminar(conn, s, ganador) {
    const esBot = s.p2 === s.botId
    let texto = `🔴🟡 *FIN DEL CONECTA 4*\n\n${render(s.board)}\n\n`
    const currency = (global.getUserCurrency?.(s.p1)) || global.currency || 'monedas'
    if (!ganador) {
        texto += `🤝 *¡Empate!* Nadie gana monedas.`
    } else {
        const ganaBot = ganador === s.botId
        const ganadorU = monedasDe(ganador)
        ganadorU.coin = (ganadorU.coin || 0) + PREMIO
        texto += ganaBot
            ? `🤖 *¡El bot gana!* Mejor suerte la próxima.\n📉 -${CASTIGO.toLocaleString('es')} ${currency}`
            : `🏆 *¡${tag(ganador)} gana!*\n💰 +${PREMIO.toLocaleString('es')} ${currency}`
        const perdedor = ganador === s.p1 ? s.p2 : s.p1
        if (!ganaBot) {
            const perdedorU = monedasDe(perdedor)
            perdedorU.coin = Math.max(0, (perdedorU.coin || 0) - CASTIGO)
            texto += `\n📉 ${tag(perdedor)} pierde ${CASTIGO.toLocaleString('es')} ${currency}`
        } else {
            const p1u = monedasDe(s.p1)
            p1u.coin = Math.max(0, (p1u.coin || 0) - CASTIGO)
        }
    }
    try { clearTimeout(s.timeout) } catch { }
    global.__c4Sesiones.delete(s.id)
    await global.db.write().catch(() => { })
    await conn.sendMessage(s.chat, { text: texto, mentions: [s.p1, s.p2], ...(s.lastMsg ? { edit: s.lastMsg } : {}) }).catch(() => { })
}

async function turnoDelBot(conn, s) {
    await new Promise(r => setTimeout(r, 1200))
    const col = jugadaBot(s.board)
    soltar(s.board, col, DISCS.bot)
    if (gana(s.board, DISCS.bot)) return terminar(conn, s, s.botId)
    if (tableroLleno(s.board)) return terminar(conn, s, null)
    s.turn = s.p1
    await conn.sendMessage(s.chat, {
        text: `🤖 *El bot juega la columna ${col + 1}*\n\n` + construirMensaje(s),
        mentions: [s.p1],
        edit: s.lastMsg
    }).catch(() => { })
}

// ── hook de jugadas: números sueltos del jugador en turno ──
export async function before(m, { conn }) {
    if (!m.text || !global.__c4Sesiones?.size) return
    // un comando con números (ej. "/r34 x video 50") NO es jugada — solo valen
    // los números sueltos, para no comerse comandos ni jugar sin querer
    if (/^[/.!:🖤]/.test(m.text.trim())) return
    const s = [...global.__c4Sesiones.values()].find(x => x.chat === m.chat && x.state === 'PLAYING' && (x.p1 === m.sender || x.p2 === m.sender))
    if (!s || s.turn !== m.sender) return
    const input = m.text.trim().replace(/[^\d]/g, '')
    if (!input) return
    const col = parseInt(input[0], 10) - 1
    if (isNaN(col) || col < 0 || col >= COLS) return
    if (colLlena(s.board, col)) {
        return conn.sendMessage(m.chat, { text: '⚠️ Esa columna está llena — elige otra.' }, { quoted: m })
    }
    const disco = s.turn === s.p1 ? DISCS.p1 : DISCS.p2
    soltar(s.board, col, disco)
    if (gana(s.board, disco)) return terminar(conn, s, s.turn)
    if (tableroLleno(s.board)) return terminar(conn, s, null)
    s.turn = s.turn === s.p1 ? s.p2 : s.p1
    await conn.sendMessage(m.chat, { text: construirMensaje(s), mentions: [s.p1, s.p2], edit: s.lastMsg }).catch(() => { })
    if (s.turn === s.botId) await turnoDelBot(conn, s)
}

let handler = async (m, { conn, usedPrefix, command, text }) => {
    const ctxErr = (global.rcanalx || {})
    const ctxWarn = (global.rcanalw || {})

    // gate de economía (los premios tocan monedas) — mismo criterio que rpg
    if (m.isGroup && !global.db.data.chats[m.chat]?.economy) {
        return conn.reply(m.chat, 'ꕤ Los comandos de *Economía* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con:\n» *' + usedPrefix + 'economy on*', m, ctxWarn)
    }

    const botId = conn.user.id.split(':')[0] + '@s.whatsapp.net'
    const user = monedasDe(m.sender)

    // ── /c4cancelar ──
    if (/^(c4cancelar|conecta4cancelar)$/.test(command)) {
        const s = [...global.__c4Sesiones.values()].find(x => x.chat === m.chat && (x.p1 === m.sender || x.p2 === m.sender))
        if (!s) return conn.reply(m.chat, 'ꕤ No tienes ninguna partida en curso.', m, ctxWarn)
        try { clearTimeout(s.timeout) } catch { }
        global.__c4Sesiones.delete(s.id)
        return conn.sendMessage(m.chat, { text: `🚫 ${tag(m.sender)} abandonó la partida.`, mentions: [m.sender] })
    }

    // ── /aceptarc4 ──
    if (/^(aceptarc4|acceptc4)$/.test(command)) {
        const s = [...global.__c4Sesiones.values()].find(x => x.chat === m.chat && x.p2 === m.sender && x.state === 'WAITING')
        if (!s) return conn.reply(m.chat, 'ꕤ No tienes ningún reto pendiente.', m, ctxWarn)
        try { clearTimeout(s.timeout) } catch { }
        s.state = 'PLAYING'
        const msg = await conn.sendMessage(m.chat, { text: construirMensaje(s), mentions: [s.p1, s.p2] })
        s.lastMsg = msg?.key
        global.__c4Sesiones.set(s.id, s)
        return
    }

    // ── ¿ya está en partida? ──
    const enJuego = [...global.__c4Sesiones.values()].find(x => x.chat === m.chat && (x.p1 === m.sender || x.p2 === m.sender))
    if (enJuego) {
        return conn.reply(m.chat, `ꕤ Ya tienes una partida en curso.\n> Manda el número de columna o *${usedPrefix}c4cancelar* para abandonar.`, m, ctxWarn)
    }

    // ── cooldown ──
    const restante = (user.c4Cooldown || 0) - Date.now()
    if (restante > 0) {
        const min = Math.ceil(restante / 60000)
        return conn.reply(m.chat, `ꕤ Debes esperar *${min} minuto${min !== 1 ? 's' : ''}* para jugar de nuevo.`, m, ctxWarn)
    }

    // ── rival: mención, cita o el bot ──
    let mencion = []
    try {
        const res = await m.mentionedJid
        if (Array.isArray(res)) mencion = res.filter(Boolean)
    } catch { }
    let rival = mencion[0] || m.quoted?.sender || null
    if (!rival || rival === m.sender) rival = botId

    if (rival !== botId) {
        const ocupado = [...global.__c4Sesiones.values()].find(x => x.chat === m.chat && (x.p1 === rival || x.p2 === rival))
        if (ocupado) return conn.reply(m.chat, 'ꕤ Ese usuario ya está en una partida.', m, ctxErr)
    }

    user.c4Cooldown = Date.now() + COOLDOWN_MS

    const id = `c4-${Date.now()}`
    const s = {
        id, chat: m.chat, p1: m.sender, p2: rival, botId,
        turn: m.sender, state: rival === botId ? 'PLAYING' : 'WAITING',
        board: crearTablero(), usedPrefix, lastMsg: null, timeout: null
    }
    global.__c4Sesiones.set(id, s)

    if (rival === botId) {
        const msg = await conn.sendMessage(m.chat, { text: construirMensaje(s), mentions: [m.sender] }, { quoted: m })
        s.lastMsg = msg?.key
    } else {
        s.timeout = setTimeout(() => {
            if (global.__c4Sesiones.has(id)) {
                global.__c4Sesiones.delete(id)
                conn.sendMessage(m.chat, { text: `⏰ El reto de ${tag(s.p1)} a ${tag(s.p2)} expiró sin respuesta.`, mentions: [s.p1, s.p2] }).catch(() => { })
            }
        }, RETO_EXPIRA_MS)
        await conn.sendMessage(m.chat, {
            text: `🔴🟡 *¡RETO CONECTA 4!*\n\n🎯 ${tag(m.sender)} reta a ${tag(rival)}\n\n${tag(rival)}, tienes *1 minuto* para responder.\n\n> *${usedPrefix}aceptarc4* para aceptar`,
            mentions: [m.sender, rival]
        }, { quoted: m })
    }
}

handler.help = ['c4', 'aceptarc4', 'c4cancelar']
handler.tags = ['rpg']
handler.command = ['conecta4', 'c4', 'connect4', 'c4cancelar', 'aceptarc4', 'conecta4cancelar', 'acceptc4']

export default handler
export { jugadaBot as _jugadaBotC4 }
