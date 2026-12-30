// ── /ahorcado — adaptado de Megumin-Bot-MD (cmds/economy/ahorcado.ts) ──
// Una partida por chat: /ahorcado arranca, se juega RESPONDIENDO al mensaje
// del tablero con una letra o la palabra completa. 6 intentos, 5 minutos.
// Ganar: +500 exp y +1000 monedas. Perder: -100 exp y -200 monedas.
// /ahorcado cancel — corta la partida (revela la palabra y aplica cooldown).
const PALABRAS = [
    'estrella', 'ventana', 'puerta', 'computadora', 'televisor', 'desenlace', 'animacion', 'instruccion', 'bicampeonato', 'melancolia', 'desconocido', 'interrogante', 'subterraneo', 'tratamiento', 'hielo', 'helado', 'reencarnacion', 'resultado', 'caricatura', 'graduacion', 'murmullo', 'escalofrio', 'colores',
    'universidad', 'biblioteca', 'telefono', 'elefante', 'hipopotamo', 'murcielago', 'arquitectura', 'electricidad', 'fotografia', 'aguacate', 'contenedor', 'tenedor', 'paralelogramo', 'circunferencia', 'yacimiento', 'jengibre', 'bumeran', 'metafisica', 'jugabilidad', 'olvidar', 'alquimia', 'silueta', 'tridente',
    'bicicleta', 'sombrero', 'paraguas', 'manzana', 'naranja', 'linterna', 'brujula', 'teclado', 'mochila', 'espejo', 'martillo', 'pincel', 'reloj', 'museo', 'aeropuerto', 'teatro', 'catedral', 'prision', 'torre', 'elegria', 'tristeza', 'sorpresa', 'calma', 'ansiedad', 'quimera', 'cosmico',
    'castillo', 'jirafa', 'serpiente', 'tortuga', 'chocolate', 'camaro', 'diccionario', 'kilometro', 'valquiria', 'relampago', 'oreja', 'anomalia', 'mondongo', 'volcan', 'arrecife', 'lechuza', 'cangrejo', 'cactus', 'pinguino', 'delfin', 'laberinto', 'pantano',
    'galaxia', 'cometa', 'ballena', 'tiburon', 'hospital', 'mercado', 'servicio', 'decadencia', 'holograma', 'ahorcado', 'ganaremos', 'diamantes', 'callejero'
]
const ARTE = [
    `\n   ------\n   |    |\n        |\n        |\n        |\n        |\n  =========`,
    `\n   ------\n   |    |\n   O    |\n        |\n        |\n        |\n  =========`,
    `\n   ------\n   |    |\n   O    |\n   |    |\n        |\n        |\n  =========`,
    `\n   ------\n   |    |\n   O    |\n  /|    |\n        |\n        |\n  =========`,
    `\n   ------\n   |    |\n   O    |\n  /|\\  |\n        |\n        |\n  =========`,
    `\n   ------\n   |    |\n   O    |\n  /|\\  |\n  /     |\n        |\n  =========`,
    `\n   ------\n   |    |\n   O    |\n  /|\\  |\n  / \\  |\n        |\n  =========`
]
const INTENTOS_MAX = 6
const TIEMPO_LIMITE = 5 * 60 * 1000
const COOLDOWN = 10 * 60 * 1000
const PREMIO_EXP = 500
const PREMIO_COIN = 1000
const CASTIGO_EXP = 100
const CASTIGO_COIN = 200

if (!global.__ahorcadoJuegos) global.__ahorcadoJuegos = {}

const msRestante = (ms) => {
    const s = Math.ceil(ms / 1000)
    const min = Math.floor(s / 60)
    if (min <= 0) return `${s} segundo${s !== 1 ? 's' : ''}`
    return `${min} minuto${min !== 1 ? 's' : ''}`
}

const usuarioDe = (jid) => (global.db.data.users[jid] = global.db.data.users[jid] || {})

const cerrarPorTiempo = (conn, chat) => {
    const juego = global.__ahorcadoJuegos[chat]
    if (!juego) return
    const u = usuarioDe(juego.player)
    u.exp = Math.max(0, (u.exp || 0) - CASTIGO_EXP)
    u.coin = Math.max(0, (u.coin || 0) - CASTIGO_COIN)
    u.ahorcadoCooldown = Date.now() + COOLDOWN
    delete global.__ahorcadoJuegos[chat]
    global.db.write().catch(() => { })
    const currency = global.getUserCurrency?.(juego.player) || global.currency || 'monedas'
    conn.sendMessage(chat, {
        text: `ꕤ ¡Tiempo agotado! La palabra era: *${juego.word}*\n> Penalización: *-${CASTIGO_EXP} exp*, *-${CASTIGO_COIN} ${currency}*\n> Espera *${msRestante(COOLDOWN)}* para jugar de nuevo.\n${ARTE[6]}`
    }).catch(() => { })
}

const tablero = (juego) => {
    const oculta = juego.hidden.join(' ')
    const usadas = [...juego.guessedLetters].join(', ').toUpperCase() || 'Ninguna'
    return `➪ *Juego del Ahorcado*\n\n> Palabra: ${oculta}\n> Intentos restantes: ${juego.attemptsLeft}\n> Letras usadas: ${usadas}\n${ARTE[INTENTOS_MAX - juego.attemptsLeft]}\n\n✧ Responde a este mensaje con una letra o la palabra completa.`
}

// ── jugadas: RESPONDIENDO al mensaje del tablero ──
export async function before(m, { conn }) {
    const juegos = global.__ahorcadoJuegos
    if (!juegos || !m.quoted || !juegos[m.chat]) return
    if (m.quoted.id !== juegos[m.chat].messageId || m.sender !== juegos[m.chat].player) return

    const juego = juegos[m.chat]
    const intento = (m.text || '').trim().toLowerCase()
    const palabra = juego.word
    const currency = global.getUserCurrency?.(m.sender) || global.currency || 'monedas'

    if (!/^[a-záéíóúüñ]+$/.test(intento)) {
        return conn.sendMessage(m.chat, { text: '✧ Solo letras — una letra o la palabra completa (sin números ni símbolos).' }, { quoted: m })
    }

    // palabra completa
    if (intento.length === palabra.length) {
        if (intento === palabra) {
            const u = usuarioDe(m.sender)
            u.exp = (u.exp || 0) + PREMIO_EXP
            u.coin = (u.coin || 0) + PREMIO_COIN
            u.ahorcadoCooldown = Date.now() + COOLDOWN
            clearTimeout(juego.timeout)
            delete juegos[m.chat]
            await global.db.write().catch(() => { })
            return conn.sendMessage(m.chat, { text: `➪ *¡Ganaste!*\n\n> La palabra era: *${palabra}*\n> Recompensa: *+${PREMIO_EXP} exp* y *+${PREMIO_COIN.toLocaleString('es')} ${currency}*\n> Espera *${msRestante(COOLDOWN)}* para jugar de nuevo.` }, { quoted: m })
        }
        juego.attemptsLeft -= 1
        if (juego.attemptsLeft <= 0) {
            const u = usuarioDe(m.sender)
            u.exp = Math.max(0, (u.exp || 0) - CASTIGO_EXP)
            u.coin = Math.max(0, (u.coin || 0) - CASTIGO_COIN)
            u.ahorcadoCooldown = Date.now() + COOLDOWN
            clearTimeout(juego.timeout)
            delete juegos[m.chat]
            await global.db.write().catch(() => { })
            return conn.sendMessage(m.chat, { text: `➪ *Perdiste*\n\n> La palabra era: *${palabra}*\n> Penalización: *-${CASTIGO_EXP} exp*, *-${CASTIGO_COIN} ${currency}*\n> Espera *${msRestante(COOLDOWN)}* para jugar de nuevo.\n${ARTE[6]}` }, { quoted: m })
        }
        const msg = await conn.sendMessage(m.chat, { text: `➪ *Palabra incorrecta*\n\n${tablero(juego)}\n\n✧ Sigue intentando — responde con una letra o palabra.` }, { quoted: m })
        juego.messageId = msg?.key?.id || juego.messageId
        return
    }

    // una letra
    if (intento.length === 1) {
        if (juego.guessedLetters.has(intento)) {
            return conn.sendMessage(m.chat, { text: `✧ La letra *${intento.toUpperCase()}* ya fue usada — prueba otra.` }, { quoted: m })
        }
        juego.guessedLetters.add(intento)
        let acierto = false
        for (let i = 0; i < palabra.length; i++) {
            if (palabra[i] === intento) { juego.hidden[i] = intento; acierto = true }
        }
        if (!acierto) juego.attemptsLeft -= 1

        // ¿completó?
        if (juego.hidden.join('') === palabra) {
            const u = usuarioDe(m.sender)
            u.exp = (u.exp || 0) + PREMIO_EXP
            u.coin = (u.coin || 0) + PREMIO_COIN
            u.ahorcadoCooldown = Date.now() + COOLDOWN
            clearTimeout(juego.timeout)
            delete juegos[m.chat]
            await global.db.write().catch(() => { })
            return conn.sendMessage(m.chat, { text: `➪ *¡Ganaste!*\n\n> La palabra era: *${palabra}*\n> Recompensa: *+${PREMIO_EXP} exp* y *+${PREMIO_COIN.toLocaleString('es')} ${currency}*\n> Espera *${msRestante(COOLDOWN)}* para jugar de nuevo.` }, { quoted: m })
        }
        if (juego.attemptsLeft <= 0) {
            const u = usuarioDe(m.sender)
            u.exp = Math.max(0, (u.exp || 0) - CASTIGO_EXP)
            u.coin = Math.max(0, (u.coin || 0) - CASTIGO_COIN)
            u.ahorcadoCooldown = Date.now() + COOLDOWN
            clearTimeout(juego.timeout)
            delete juegos[m.chat]
            await global.db.write().catch(() => { })
            return conn.sendMessage(m.chat, { text: `➪ *Perdiste*\n\n> La palabra era: *${palabra}*\n> Penalización: *-${CASTIGO_EXP} exp*, *-${CASTIGO_COIN} ${currency}*\n> Espera *${msRestante(COOLDOWN)}* para jugar de nuevo.\n${ARTE[6]}` }, { quoted: m })
        }
        const msg = await conn.sendMessage(m.chat, { text: tablero(juego) }, { quoted: m })
        juego.messageId = msg?.key?.id || juego.messageId
    }
}

let handler = async (m, { conn, usedPrefix, command, text }) => {
    const ctxErr = (global.rcanalx || {})
    const ctxWarn = (global.rcanalw || {})
    const juegos = global.__ahorcadoJuegos

    if (m.isGroup && !global.db.data.chats[m.chat]?.economy) {
        return conn.reply(m.chat, 'ꕤ Los comandos de *Economía* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con:\n» *' + usedPrefix + 'economy on*', m, ctxWarn)
    }

    // cancelar
    if (/^(cancel|cancelar|salir)$/.test((text || '').trim().toLowerCase())) {
        const juego = juegos[m.chat]
        if (!juego || juego.player !== m.sender) return conn.reply(m.chat, 'ꕤ No tienes ninguna partida activa aquí.', m, ctxWarn)
        clearTimeout(juego.timeout)
        const u = usuarioDe(m.sender)
        u.ahorcadoCooldown = Date.now() + COOLDOWN
        const palabra = juego.word
        delete juegos[m.chat]
        await global.db.write().catch(() => { })
        return conn.reply(m.chat, `ꕤ Juego cancelado — la palabra era: *${palabra}*\n> Espera *${msRestante(COOLDOWN)}* para jugar de nuevo.`, m, ctxWarn)
    }

    if (juegos[m.chat]) {
        return conn.reply(m.chat, `ꕤ Ya hay un ahorcado activo en este chat.\n> Se juega respondiendo al tablero, o *${usedPrefix}${command} cancel* para cortarlo.`, m, ctxWarn)
    }

    const user = usuarioDe(m.sender)
    const restante = (user.ahorcadoCooldown || 0) - Date.now()
    if (restante > 0) {
        return conn.reply(m.chat, `ꕤ Debes esperar *${msRestante(restante)}* para jugar de nuevo.`, m, ctxWarn)
    }

    const palabra = PALABRAS[Math.floor(Math.random() * PALABRAS.length)]
    const juego = {
        word: palabra,
        hidden: Array(palabra.length).fill('_'),
        attemptsLeft: INTENTOS_MAX,
        guessedLetters: new Set(),
        messageId: null,
        player: m.sender,
        timeout: null
    }
    juegos[m.chat] = juego

    // revelar una letra de cortesía
    const letraRevelada = palabra[Math.floor(Math.random() * palabra.length)]
    for (let i = 0; i < palabra.length; i++) if (palabra[i] === letraRevelada) juego.hidden[i] = letraRevelada
    juego.guessedLetters.add(letraRevelada)

    juego.timeout = setTimeout(() => cerrarPorTiempo(conn, m.chat), TIEMPO_LIMITE)

    const currency = global.getUserCurrency?.(m.sender) || global.currency || 'monedas'
    const msg = await conn.reply(m.chat,
        `➪ *Juego del Ahorcado*\n\n> Palabra: ${juego.hidden.join(' ')}\n> Intentos restantes: ${INTENTOS_MAX}\n> Letras usadas: ${letraRevelada.toUpperCase()}\n${ARTE[0]}\n\n✧ Responde a este mensaje con una letra o la palabra completa — tienes *5 minutos*.\n> Ganar: *+${PREMIO_EXP} exp* y *+${PREMIO_COIN.toLocaleString('es')} ${currency}* · Perder: *-${CASTIGO_EXP} exp* y *-${CASTIGO_COIN} ${currency}*`, m, ctxErr)
    juego.messageId = msg?.key?.id || null
    if (!juego.messageId) { clearTimeout(juego.timeout); delete juegos[m.chat] }
}

handler.help = ['ahorcado']
handler.tags = ['rpg']
handler.command = ['ahorcado', 'hangman']

export default handler
