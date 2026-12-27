import fetch from 'node-fetch'
import * as cheerio from 'cheerio'

// /xnxx · /buscarxnxx — buscador de XNXX (scrape del HTML, sin API oficial).
// /xnxxdl <número> — descarga el resultado <número> de la última búsqueda de
// ESTE usuario en ESTE chat (caché en memoria, 30 min).
// Patrón adaptado de Megumin-Bot-MD (cmds/nsfw/xnxx.ts): scrape de
// xnxx.com/search/<q>/<página> y extracción de las URLs del player desde el
// script html5player (setVideoUrlLow/High/HLS). El video sale como DOCUMENTO
// con miniatura (los mp4 de xnxx pasan de 50MB — como video normal WhatsApp
// los comprime a porquería o truena el upload).
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36' }
const ITEMS = 10
const CACHE_MS = 30 * 60 * 1000
const DL_TIMEOUT = 60_000

// caché por chat+usuario (clave normalizada sin :device)
const claveDe = (m) => `${m.chat.split(':')[0]}_${m.sender.split(':')[0]}`
const limpiarCache = () => {
    const ahora = Date.now()
    for (const [k, v] of global.__xnxxCache || []) {
        if (ahora - v.ts > CACHE_MS) global.__xnxxCache.delete(k)
    }
}

const buscarXnxx = async (query, pagina = 1) => {
    const ruta = pagina > 1 ? `/${pagina}` : ''
    const res = await fetch(`https://www.xnxx.com/search/${encodeURIComponent(query)}${ruta}`, {
        headers: HEADERS,
        timeout: 20_000
    })
    if (!res.ok) throw new Error(`XNXX respondió HTTP ${res.status}`)
    const $ = cheerio.load(await res.text())
    const resultados = []
    $('div[id*="video"]').each((_, bloque) => {
        const titulo = $(bloque).find('.thumb-under p:nth-of-type(1) a').text().trim()
        const vistas = $(bloque).find('.thumb-under p.metadata span.right').contents().not('span.superfluous').text().trim()
        const resolucion = $(bloque).find('.thumb-under p.metadata span.video-hd').contents().not('span.superfluous').text().trim()
        const duracion = $(bloque).find('.thumb-under p.metadata').contents().not('span').text().trim()
        const portada = $(bloque).find('.thumb-inside .thumb img').attr('data-src') || null
        const href = $(bloque).find('.thumb-inside .thumb a').attr('href')
        if (titulo && href) {
            resultados.push({
                titulo,
                vistas: vistas || null,
                resolucion: resolucion || null,
                duracion: duracion || null,
                portada,
                url: 'https://www.xnxx.com' + href.replace('/THUMBNUM/', '/')
            })
        }
    })
    return resultados.slice(0, ITEMS)
}

const descargarXnxx = async (url) => {
    const res = await fetch(url, { headers: HEADERS, timeout: 20_000 })
    if (!res.ok) throw new Error(`XNXX respondió HTTP ${res.status}`)
    const $ = cheerio.load(await res.text())
    const script = $('#video-player-bg > script:nth-child(6)').html() || ''
    const extraer = (re) => (script.match(re) || [])[1] || null
    const low = extraer(/html5player\.setVideoUrlLow\('(.*?)'\);/)
    const high = extraer(/html5player\.setVideoUrlHigh\('(.*?)'\);/)
    if (!low && !high) throw new Error('no pude extraer el mp4 de la página (cambió el player?)')
    return { mp4: high || low, portada: extraer(/html5player\.setThumbUrl\('(.*?)'\);/) }
}

const bufferDe = async (url, timeout = DL_TIMEOUT) => {
    const res = await fetch(url, { headers: HEADERS, timeout })
    if (!res.ok) throw new Error(`descarga HTTP ${res.status}`)
    return await res.buffer()
}

let handler = async (m, { conn, command, args, text, usedPrefix }) => {
    if (!global.db?.data?.chats?.[m.chat]?.nsfw && m.isGroup) {
        return m.reply(`ꕤ El contenido *NSFW* está desactivado en este grupo.\n> Un administrador puede activarlo con: *${usedPrefix}nsfw on*`)
    }

    if (!global.__xnxxCache) global.__xnxxCache = new Map()
    limpiarCache()

    // ── /xnxxdl <n> — descarga el resultado numerado ──
    if (/^xnxxdl$/i.test(command)) {
        const cache = global.__xnxxCache.get(claveDe(m))
        if (!cache) {
            return m.reply(`ꕤ No hay búsquedas activas para ti.\n> Busca primero: *${usedPrefix}xnxx <busqueda>*`)
        }
        const num = parseInt(args[0], 10)
        if (!num || num < 1 || num > cache.resultados.length) {
            return m.reply(`ꕤ Elige un número del *1* al *${cache.resultados.length}*.\n> Ejemplo: *${usedPrefix}xnxxdl 3*`)
        }
        const elegido = cache.resultados[num - 1]
        await m.react('🕒')
        try {
            const { mp4, portada } = await descargarXnxx(elegido.url)
            const videoBuffer = await bufferDe(mp4)
            let miniatura
            if (portada) {
                try {
                    const thumbBuf = await bufferDe(portada, 15_000)
                    if (thumbBuf.length < 8_000_000) miniatura = thumbBuf
                } catch {}
            }
            await conn.sendMessage(m.chat, {
                document: videoBuffer,
                mimetype: 'video/mp4',
                fileName: `${(elegido.titulo || 'xnxx').replace(/[^a-z0-9]/gi, '_').slice(0, 60)}.mp4`,
                ...(miniatura ? { jpegThumbnail: miniatura } : {}),
                caption: `ꕤ *${elegido.titulo.slice(0, 80)}*\n> ${elegido.duracion || '—'} · ${elegido.vistas || '—'} · ${elegido.resolucion || '—'}`
            }, { quoted: m })
            await m.react('✅')
        } catch (e) {
            console.error('xnxxdl:', e?.message || e)
            await m.react('❌')
            return m.reply(`ꕤ No se pudo descargar el video.\n> ${String(e?.message || e).slice(0, 120)}`)
        }
        return
    }

    // ── /xnxx <busqueda> [pagina] — búsqueda y lista numerada ──
    const partes = (text || '').trim().split(/\s+/)
    let pagina = 1
    if (partes.length > 1 && /^\d{1,2}$/.test(partes[0])) {
        pagina = Math.max(1, parseInt(partes[0], 10))
        partes.shift()
    }
    const query = partes.join(' ').trim()
    if (!query) {
        return m.reply(`ꕤ Escribe qué buscar en *XNXX*.\n> Ejemplo: *${usedPrefix}xnxx latina*\n> Página: *${usedPrefix}xnxx 2 latina* · Descarga: *${usedPrefix}xnxxdl <número>*`)
    }

    await m.react('🕒')
    let resultados
    try {
        resultados = await buscarXnxx(query, pagina)
    } catch (e) {
        console.error('xnxx search:', e?.message || e)
        await m.react('❌')
        return m.reply(`ꕤ XNXX no respondió bien.\n> ${String(e?.message || e).slice(0, 120)}`)
    }
    if (!resultados.length) {
        await m.react('🤷')
        return m.reply(`ꕤ Sin resultados para *${query}*${pagina > 1 ? ` en la página ${pagina}` : ''}.`)
    }

    global.__xnxxCache.set(claveDe(m), { resultados, ts: Date.now() })

    const lista = resultados.map((r, i) => {
        const extra = [r.duracion, r.resolucion, r.vistas].filter(Boolean).join(' · ')
        return `> *${i + 1}.* ${r.titulo.slice(0, 60)}\n> ⌞ ${extra || 'sin datos'}`
    }).join('\n')

    await m.react('✅')
    return m.reply(`ꕥ *XNXX · ${query}*${pagina > 1 ? ` (página ${pagina})` : ''}\n\n${lista}\n\n> Descarga uno con: *${usedPrefix}xnxxdl <número>*\n> Válido 30 minutos.`)
}

handler.help = ['xnxx <busqueda>', 'xnxxdl <numero>']
handler.tags = ['nsfw']
handler.command = ['xnxx', 'buscarxnxx', 'xnxxdl']

export default handler
