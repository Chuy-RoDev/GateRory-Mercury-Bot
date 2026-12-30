// ── /hobby — pasatiempos por CATEGORÍA + uno personalizado por 1M de monedas ──
// Petición del dueño (spec exacta): "Que se puedan elegir los de x categoria,
// y pa poder colocar uno personalizado 1m de monedas".
//   /hobby                 → tu hobby actual + menú de categorías
//   /hobby <categoría>     → hobbies de esa categoría, numerados
//   /hobby <cat> <n|nombre>→ se pone ese hobby (GRATIS, cambiar las veces que sea)
//   /hobby <nombre>        → busca el hobby por nombre en todas las categorías
//   /hobby personalizado <texto> → hobby único tuyo — cuesta 1,000,000 monedas
//   /hobby quitar          → se limpia el hobby
// El hobby se guarda en user.hobby = { texto, cat, custom } y se muestra en el
// /profile. Las categorías son fijas (curadas a mano, sin emojis raros).
let handler = async (m, { conn, usedPrefix, command, args, text }) => {
    const ctxErr = (global.rcanalx || {})
    const ctxWarn = (global.rcanalw || {})
    const ctxOk = (global.rcanalr || {})

    const COSTO_CUSTOM = 1_000_000

    // ── categorías y hobbies (nombre corto para match, emoji aparte) ──
    const CATEGORIAS = {
        arte: {
            nombre: 'Arte y Crear', emoji: '🎨',
            hobbies: ['✏️ Dibujar', '🖌️ Pintar', '✍️ Escribir', '📸 Fotografía', '🎤 Cantar', '🎹 Tocar el piano', '🎸 Tocar la guitarra', '🕺 Bailar', '🏺 Cerámica', '🧵 Costura', '🧶 Tejer', '🍰 Repostería']
        },
        gaming: {
            nombre: 'Gaming', emoji: '🎮',
            hobbies: ['🎮 Videojuegos', '♟️ Ajedrez', '🎲 Juegos de mesa', '🧩 Rompecabezas', '🃏 Coleccionar cartas', '🕹️ Arcadia retró']
        },
        deportes: {
            nombre: 'Deportes', emoji: '⚽',
            hobbies: ['⚽ Fútbol', '🏀 Básquetbol', '🏋️ Gimnasio', '🏃 Correr', '🏊 Nadar', '🚴 Ciclismo', '🥊 Box', '🛹 Skate', '🧗 Escalar']
        },
        cocina: {
            nombre: 'Cocina y Sabores', emoji: '🍳',
            hobbies: ['🍳 Cocinar', '🥖 Hornear', '☕ Café de especialidad', '🌶️ Cocinar picante', '🍖 Asador', '🍧 Postres']
        },
        tranquilidad: {
            nombre: 'Vida Tranquila', emoji: '🌿',
            hobbies: ['📖 Leer', '🧘 Meditar', '😴 Dormir', '📺 Ver series', '🌱 Jardinería', '🎧 Escuchar música', '🛁 Spa en casa']
        },
        aventura: {
            nombre: 'Aventura y Naturaleza', emoji: '🌳',
            hobbies: ['🏕️ Acampar', '🎣 Pescar', '🥾 Senderismo', '🏄 Surf', '🤿 Buceo', '🌌 Astronomía', '✈️ Viajar']
        },
        tech: {
            nombre: 'Ciencia y Tech', emoji: '🔬',
            hobbies: ['💻 Programar', '🤖 Robótica', '🧪 Experimentos', '🌦️ Meteorología', '📻 Radioafición', '📊 Invertir']
        },
        cultura: {
            nombre: 'Cultura', emoji: '📚',
            hobbies: ['🗣️ Aprender idiomas', '🏛️ Historia', '🎭 Teatro', '🎬 Cine', '📝 Poesía', '🗺️ Geografía']
        }
    }

    const normalizar = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '')

    const user = (global.db.data.users[m.sender] = global.db.data.users[m.sender] || {})
    const actual = user.hobby ? user.hobby.texto : null

    const textoAyuda = (extra = '') =>
        `${extra}ꕤ *H O B B Y* 〤 Pasatiempos${actual ? `\n\n❀ Tu hobby actual » *${actual}*${user.hobby?.custom ? ' _(personalizado)_' : ''}` : ''}\n\n` +
        `✰ *Categorías:*\n` +
        Object.entries(CATEGORIAS).map(([clave, cat], i) => `${cat.emoji} *${i + 1}.* ${cat.nombre} _(${cat.hobbies.length})_`).join('\n') +
        `\n\n> Ver una categoría: *${usedPrefix}hobby arte*\n> Elegir directo: *${usedPrefix}hobby arte 1*\n> Por nombre: *${usedPrefix}hobby dibujar*\n> Uno personalizado: *${usedPrefix}hobby personalizado <texto>* — cuesta *${COSTO_CUSTOM.toLocaleString('es')} monedas*\n> Quitarlo: *${usedPrefix}hobby quitar*`

    // ── /hobby quitar ──
    const entrada = (text || '').trim()
    const primera = normalizar(args?.[0])
    if (/^(quitar|borrar|off|reset|eliminar)$/.test(primera)) {
        if (!user.hobby) return conn.reply(m.chat, 'ꕤ No tienes hobby puesto.', m, ctxWarn)
        delete user.hobby
        await global.db.write()
        return conn.reply(m.chat, 'ꕤ Hobby eliminado — tu perfil queda sin pasatiempo.', m, ctxOk)
    }

    // ── /hobby personalizado <texto> — cuesta 1M ──
    if (/^(personalizado|custom|otro|propio)$/.test(primera)) {
        const loQuiero = entrada.replace(/^\S+\s*/, '').trim()
        if (!loQuiero) {
            return conn.reply(m.chat, `ꕤ Escribe cómo se llama tu hobby personalizado.\n> Ejemplo: *${usedPrefix}hobby personalizado Coleccionar sneakers*\n> Cuesta *${COSTO_CUSTOM.toLocaleString('es')} monedas* — de tu cartera.`, m, ctxErr)
        }
        const limpio = loQuiero.replace(/[\n\r]+/g, ' ').replace(/\s+/g, ' ').slice(0, 40).trim()
        if (limpio.length < 2) return conn.reply(m.chat, 'ꕤ Eso es demasiado corto para un hobby.', m, ctxErr)

        // gate de economía en grupos (mismo criterio que los comandos rpg:
        // el custom gasta monedas de la economía)
        if (m.isGroup && !global.db.data.chats[m.chat]?.economy) {
            return conn.reply(m.chat, 'ꕤ El hobby personalizado usa *monedas* y la economía está apagada en este grupo.\n> Hazlo por privado o pidele a un admin *' + usedPrefix + 'economy on*.', m, ctxWarn)
        }

        const monedas = user.coin || 0
        if (monedas < COSTO_CUSTOM) {
            const falta = COSTO_CUSTOM - monedas
            return conn.reply(m.chat, `ꕤ El hobby personalizado cuesta *${COSTO_CUSTOM.toLocaleString('es')} monedas* y tienes *${monedas.toLocaleString('es')}* en la cartera.\n> Te faltan *${falta.toLocaleString('es')}* — los de la categoría son gratis, o usa *${usedPrefix}daily* / *${usedPrefix}weekly* / *${usedPrefix}slot* para juntarlas.`, m, ctxWarn)
        }

        // si ya tenía ESE mismo custom, no cobrar dos veces
        if (user.hobby?.custom && user.hobby.texto === limpio) {
            return conn.reply(m.chat, `ꕤ Ya tienes ese hobby puesto: *${limpio}*`, m, ctxWarn)
        }

        user.coin = monedas - COSTO_CUSTOM
        user.hobby = { texto: limpio, cat: 'custom', custom: true }
        await global.db.write()
        return conn.reply(m.chat, `ꕤ Listo — hobby personalizado: *${limpio}*\n> Se cobraron *${COSTO_CUSTOM.toLocaleString('es')} monedas* (te quedan *${(user.coin).toLocaleString('es')}* en la cartera).`, m, ctxOk)
    }

    // ── sin argumentos: estado + menú de categorías ──
    if (!entrada) return conn.reply(m.chat, textoAyuda(), m, ctxErr)

    // ── resolver categoría: por número o por nombre ──
    const claves = Object.keys(CATEGORIAS)
    let claveCat = null
    if (/^\d{1,2}$/.test(args[0])) {
        const n = parseInt(args[0], 10)
        if (n >= 1 && n <= claves.length) claveCat = claves[n - 1]
        else return conn.reply(m.chat, `ꕤ Solo hay *${claves.length}* categorías (del 1 al ${claves.length}).`, m, ctxErr)
    } else {
        claveCat = claves.find(k => normalizar(k) === primera || normalizar(CATEGORIAS[k].nombre).includes(primera)) || null
    }

    // ── con categoría resuelta ──
    if (claveCat) {
        const cat = CATEGORIAS[claveCat]
        // el número del hobby siempre viene en el SEGUNDO token:
        // "/hobby arte 3" y "/hobby 2 3" → args[1]
        const posibleNum = args[1] || ''
        if (!/^\d{1,2}$/.test(posibleNum)) {
            // listar hobbies de la categoría
            const lista = cat.hobbies.map((h, i) => `❀ *${i + 1}.* ${h}`).join('\n')
            return conn.reply(m.chat, `${cat.emoji} *${cat.nombre}*\n\n${lista}\n\n> Elige con: *${usedPrefix}hobby ${claveCat} <número>*`, m, ctxErr)
        }
        const n = parseInt(posibleNum, 10)
        if (n < 1 || n > cat.hobbies.length) {
            return conn.reply(m.chat, `ꕤ Número fuera de la lista — van del *1* al *${cat.hobbies.length}*.`, m, ctxErr)
        }
        const elegido = cat.hobbies[n - 1]
        user.hobby = { texto: elegido, cat: claveCat, custom: false }
        await global.db.write()
        return conn.reply(m.chat, `ꕤ Hobby puesto: *${elegido}*\n> Cambiarlo las veces que quieras — los de categoría son gratis.`, m, ctxOk)
    }

    // ── sin categoría: buscar por nombre en todas ──
    const buscado = normalizar(entrada)
    for (const [clave, cat] of Object.entries(CATEGORIAS)) {
        const idx = cat.hobbies.findIndex(h => normalizar(h) === buscado || normalizar(h).includes(buscado))
        if (idx !== -1) {
            user.hobby = { texto: cat.hobbies[idx], cat: clave, custom: false }
            await global.db.write()
            return conn.reply(m.chat, `ꕤ Hobby puesto: *${cat.hobbies[idx]}* _(categoría: ${cat.nombre})_`, m, ctxOk)
        }
    }

    return conn.reply(m.chat, textoAyuda(`ꕤ No encontré un hobby así en las categorías.\n\n`), m, ctxErr)
}

handler.help = ['hobby']
handler.tags = ['profile']
handler.command = ['hobby', 'pasatiempo', 'sethobby']

export default handler
