import fetch from 'node-fetch'
import * as cheerio from 'cheerio'
import fs from 'fs'
import path from 'path'

// /xnxx busca, /xnxxdl <n> baja ese resultado de la lista (caché 30 min)
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36' }
const ITEMS = 10
const CACHE_MS = 30 * 60 * 1000
const TOPE_VIDEO = 64 * 1024 * 1024    // arriba de esto whatsapp ya no lo sube como video
const TOPE_BYTES = 150 * 1024 * 1024   // tope duro (hasta de documento)
const INACTIVIDAD_MS = 45_000          // sin datos durante 45s → abort
const mb = (b) => (b / 1048576).toFixed(1)

const avisoLimite = (peso) =>
    `╭─「 ⚠️ 𝗟í𝗺𝗶𝘁𝗲 」\n` +
    `│\n` +
    `│ ✦ El video pesa *${peso} MB*, muy grande hasta de documento.\n` +
    `│ ✦ Tope: *150 MB* — elige otro más corto de la lista.\n` +
    `╰─────────────────`

const buscarXnxx = async (query, pagina = 1) => {
    const ruta = pagina > 1 ? `/${pagina}` : ''
    const ctrl = AbortSignal.timeout(25_000)
    const res = await fetch(`https://www.xnxx.com/search/${encodeURIComponent(query)}${ruta}`, {
        headers: HEADERS,
        signal: ctrl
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

// extracción en 3 capas: player clásico, JSON-LD y cdn — la primera que pega gana
export const extraerDe = (html) => {
    const desescapar = (s) => s.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/\\'/g, "'")
    const capa = (re) => {
        const m = html.match(re)
        return m ? desescapar(m[1]) : null
    }
    let low = capa(/setVideoUrlLow\('([^']+)'\)/) || capa(/setVideoUrlLow\("([^"]+)"\)/)
    let high = capa(/setVideoUrlHigh\('([^']+)'\)/) || capa(/setVideoUrlHigh\("([^"]+)"\)/)
    const portada = capa(/setThumbUrl\('([^']+)'\)/) || capa(/setThumbUrl\("([^"]+)"\)/)
    if (!high) high = capa(/"contentUrl"\s*:\s*"([^"]+\.mp4[^"]*)"/)
    if (!high) {
        const u = html.match(/https?:\/\/[a-z0-9.-]*xnxx-cdn\.com\/[^\s"'<>]+\.mp4[^\s"'<>]*/i)
        if (u) high = desescapar(u[0])
    }
    return { low, high, portada }
}

// páginas trampa: HTTP 200 que no es el video (anti-bot o video borrado)
export const detectarTrampa = (html) => {
    if (/just a moment|cf-chl|cf-browser-verification|challenge-platform|attention required/i.test(html)) {
        return 'xnxx puso una verificación anti-bot en el camino (IP marcada) — espera un rato y prueba de nuevo'
    }
    if (/no longer available|has been deleted|video not found|page not found/i.test(html)) {
        return 'ese video ya no existe en xnxx (lo borraron) — elige otro de la lista'
    }
    return null
}

const descargarXnxx = async (url) => {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(25_000) })
    if (!res.ok) {
        const causa = res.status === 404 ? ' — ese video ya no existe (lo borraron), elige otro de la lista'
            : (res.status === 403 || res.status === 503) ? ' — xnxx nos bloqueó la petición (anti-bot), intenta en unos minutos' : ''
        throw new Error(`XNXX respondió HTTP ${res.status}${causa}`)
    }
    const html = await res.text()

    const trampa = detectarTrampa(html)
    if (trampa) throw new Error(trampa)

    const { low, high, portada } = extraerDe(html)
    if (!low && !high) {
        const conPlayer = /html5player/.test(html)
        const pista = conPlayer
            ? 'la página trae el player pero sin urls mp4 (formato nuevo — reporta al bot)'
            : 'la página llegó SIN el player (anti-bot o variante rara del sitio)'
        throw new Error(`no pude extraer el mp4 (${pista} — llegaron ${(html.length / 1024).toFixed(0)} KB)`)
    }
    return { low, high, portada }
}

// peso por HEAD (0 si el servidor no lo dice)
const tamanoDe = async (url) => {
    if (!url) return 0
    try {
        const res = await fetch(url, { method: 'HEAD', headers: HEADERS, signal: AbortSignal.timeout(15_000) })
        if (res.ok) return parseInt(res.headers.get('content-length') || '0', 10) || 0
    } catch { }
    return 0
}

// streaming a archivo + watchdog de inactividad (nada de buffers gigantes en RAM)
const bajarAArchivo = (url, destino) => new Promise((resolve, reject) => {
    let ultimo = Date.now()
    let terminado = false
    const limpiar = () => {
        clearInterval(timer)
        try { stream?.destroy?.() } catch { }
        try { file?.destroy?.() } catch { }
        try { if (!terminado) fs.rmSync(destino, { force: true }) } catch { }
    }
    const fallo = (e) => { if (terminado) return; limpiar(); reject(e instanceof Error ? e : new Error(String(e))) }
    const timer = setInterval(() => {
        if (Date.now() - ultimo > INACTIVIDAD_MS) fallo(new Error(`la descarga se quedó colgada (${Math.round(INACTIVIDAD_MS / 1000)}s sin datos)`))
    }, 3000)

    let stream = null
    let file = null
    fetch(url, { headers: HEADERS }).then(res => {
        if (!res.ok) throw new Error(`descarga HTTP ${res.status}`)
        stream = res.body
        file = fs.createWriteStream(destino)
        stream.on('data', () => { ultimo = Date.now() })
        stream.on('error', fallo)
        file.on('error', fallo)
        file.on('finish', () => {
            terminado = true
            clearInterval(timer)
            try { resolve(fs.statSync(destino).size) } catch (e) { reject(e) }
        })
        stream.pipe(file)
    }).catch(fallo)
})

const bufferDe = async (url, timeoutMs = 15_000) => {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) throw new Error(`descarga HTTP ${res.status}`)
    return await res.arrayBuffer()
}

// tmp/xnxx (la crea si falta)
const tmpDir = () => {
    const d = path.join(process.cwd(), 'tmp', 'xnxx')
    try { fs.mkdirSync(d, { recursive: true }) } catch { }
    return d
}

// caché por chat+usuario
const claveDe = (m) => `${m.chat.split(':')[0]}_${m.sender.split(':')[0]}`
const limpiarCache = () => {
    const ahora = Date.now()
    for (const [k, v] of global.__xnxxCache || []) {
        if (ahora - v.ts > CACHE_MS) global.__xnxxCache.delete(k)
    }
}

// prioridad: que llegue como video — alta si cabe, si no la ligera,
// y el documento solo cuando ni la ligera entra
export const elegirMp4 = (high, low, tAlta, tMedia) => {
    if (high && tAlta && tAlta <= TOPE_VIDEO) return { mp4: high, calidad: `alta · ${mb(tAlta)} MB` }
    if (low && tMedia && tMedia <= TOPE_VIDEO) return { mp4: low, calidad: `media · ${mb(tMedia)} MB` }
    if (low && tMedia && tMedia <= TOPE_BYTES) return { mp4: low, calidad: `media · ${mb(tMedia)} MB` }
    if (high && tAlta && tAlta <= TOPE_BYTES) return { mp4: high, calidad: `alta · ${mb(tAlta)} MB` }
    if (high && !tAlta) return { mp4: high, calidad: 'peso desconocido' }
    if (low && !tMedia) return { mp4: low, calidad: 'peso desconocido' }
    return { mp4: null, calidad: '' }
}

let handler = async (m, { conn, command, args, text, usedPrefix }) => {
    if (!global.db?.data?.chats?.[m.chat]?.nsfw && m.isGroup) {
        return m.reply(
            `╭─「 🔞 𝗫𝗡𝗫𝗫 」\n` +
            `│\n` +
            `│ ✦ El contenido *NSFW* está desactivado en este grupo.\n` +
            `│ ✦ Un admin lo activa con: *${usedPrefix}nsfw on*\n` +
            `╰─────────────────`
        )
    }

    if (!global.__xnxxCache) global.__xnxxCache = new Map()
    limpiarCache()

    // ── /xnxxdl <n> — descarga el resultado numerado ──
    if (/^xnxxdl$/i.test(command)) {
        const cache = global.__xnxxCache.get(claveDe(m))
        if (!cache) {
            return m.reply(
                `╭─「 🔞 𝗫𝗡𝗫𝗫 」\n` +
                `│\n` +
                `│ ✦ No tienes búsquedas activas.\n` +
                `│ ✦ Busca primero: *${usedPrefix}xnxx <busqueda>*\n` +
                `╰─────────────────`
            )
        }
        const num = parseInt(args[0], 10)
        if (!num || num < 1 || num > cache.resultados.length) {
            return m.reply(
                `╭─「 🔞 𝗫𝗡𝗫𝗫 」\n` +
                `│\n` +
                `│ ✦ Elige un número del *1* al *${cache.resultados.length}*.\n` +
                `│ ✦ Ejemplo: *${usedPrefix}xnxxdl 3*\n` +
                `╰─────────────────`
            )
        }
        const elegido = cache.resultados[num - 1]
        await m.react('🕒')

        const archivo = path.join(tmpDir(), `x_${Date.now()}_${num}.mp4`)
        try {
            const { low, high, portada } = await descargarXnxx(elegido.url)
            const [tAlta, tMedia] = await Promise.all([tamanoDe(high), tamanoDe(low)])

            const { mp4, calidad } = elegirMp4(high, low, tAlta, tMedia)
            if (!mp4) {
                await m.react('❌')
                return m.reply(avisoLimite(mb(Math.min(tAlta || Infinity, tMedia || Infinity))))
            }

            await m.reply(
                `╭─「 ⬇️ 𝗕𝗮𝗷𝗮𝗻𝗱𝗼 」\n` +
                `│\n` +
                `│ ✦ Calidad: _${calidad}_\n` +
                `│\n` +
                `│ _Los pesados tardan, no repitas el comando._\n` +
                `╰─────────────────`
            )

            const bytes = await bajarAArchivo(mp4, archivo)
            if (!bytes) throw new Error('la descarga terminó vacía')
            if (bytes > TOPE_BYTES) {
                await m.react('❌')
                return m.reply(avisoLimite(mb(bytes)))
            }

            let miniatura
            if (portada) {
                try {
                    const thumbBuf = await bufferDe(portada, 15_000)
                    if (thumbBuf.byteLength < 8_000_000) miniatura = Buffer.from(thumbBuf)
                } catch { }
            }

            const titulo = (elegido.titulo || 'video').slice(0, 80)
            const extra = [elegido.duracion, elegido.resolucion, elegido.vistas].filter(Boolean).join(' · ') || '—'
            const nombre = `${(elegido.titulo || 'xnxx').replace(/[^a-z0-9]/gi, '_').slice(0, 60)}.mp4`
            const captionVideo =
                `╭─「 🎬 𝗩𝗶𝗱𝗲𝗼 」\n` +
                `│ ✦ *${titulo}*\n` +
                `│ ✦ ${extra} · ${mb(bytes)} MB\n` +
                `│ _Descarga completada._ ✅\n` +
                `╰─────────────────`
            const captionDoc =
                `╭─「 📁 𝗗𝗼𝗰𝘂𝗺𝗲𝗻𝘁𝗼 」\n` +
                `│ ✦ *${titulo}*\n` +
                `│ ✦ ${extra} · ${mb(bytes)} MB\n` +
                `│ ✦ Pasó del tope de video, va completo aquí.\n` +
                `│ _Descarga completada._ ✅\n` +
                `╰─────────────────`

            // el peso real manda: bajó en menos de 64 MB → video directo al chat
            const comoVideo = bytes <= TOPE_VIDEO
            try {
                await conn.sendMessage(m.chat, comoVideo ? {
                    video: { url: archivo },
                    mimetype: 'video/mp4',
                    fileName: nombre,
                    ...(miniatura ? { jpegThumbnail: miniatura } : {}),
                    caption: captionVideo
                } : {
                    document: { url: archivo },
                    mimetype: 'video/mp4',
                    fileName: nombre,
                    ...(miniatura ? { jpegThumbnail: miniatura } : {}),
                    caption: captionDoc
                }, { quoted: m })
            } catch (e) {
                // whatsapp le dijo no al video: de documento casi siempre pasa
                if (!comoVideo) throw e
                console.error('xnxxdl video:', e?.message || e)
                await conn.sendMessage(m.chat, {
                    document: { url: archivo },
                    mimetype: 'video/mp4',
                    fileName: nombre,
                    ...(miniatura ? { jpegThumbnail: miniatura } : {}),
                    caption: captionDoc
                }, { quoted: m })
            }
            await m.react('✅')
        } catch (e) {
            console.error('xnxxdl:', e?.message || e)
            await m.react('❌')
            return m.reply(
                `╭─「 ⚠︎ 𝗘𝗿𝗿𝗼𝗿 」\n` +
                `│ _${String(e?.message || e).slice(0, 120)}_\n` +
                `╰─────────────────`
            )
        } finally {
            try { fs.rmSync(archivo, { force: true }) } catch { }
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
        return m.reply(
            `╭─「 🔞 𝗫𝗡𝗫𝗫 」\n` +
            `│\n` +
            `│ ✦ Uso: *${usedPrefix + command} <busqueda>*\n` +
            `│ ✦ Ejemplo: *${usedPrefix + command} latina*\n` +
            `│ ✦ Página: *${usedPrefix}xnxx 2 <busqueda>*\n` +
            `│ ✦ Descarga: *${usedPrefix}xnxxdl <numero>*\n` +
            `│\n` +
            `│ _Ingresa lo que quieres buscar._\n` +
            `╰─────────────────`
        )
    }

    await m.react('🕒')
    let resultados
    try {
        resultados = await buscarXnxx(query, pagina)
    } catch (e) {
        console.error('xnxx search:', e?.message || e)
        await m.react('❌')
        return m.reply(
            `╭─「 ⚠︎ 𝗘𝗿𝗿𝗼𝗿 」\n` +
            `│ _${String(e?.message || e).slice(0, 120)}_\n` +
            `╰─────────────────`
        )
    }
    if (!resultados.length) {
        await m.react('🤷')
        return m.reply(
            `╭─「 🔞 𝗫𝗡𝗫𝗫 」\n` +
            `│\n` +
            `│ ✦ Sin resultados para *${query}*${pagina > 1 ? ` en la página ${pagina}` : ''}.\n` +
            `╰─────────────────`
        )
    }

    global.__xnxxCache.set(claveDe(m), { resultados, ts: Date.now() })

    const lista = resultados.map((r, i) => {
        const extra = [r.duracion, r.resolucion, r.vistas].filter(Boolean).join(' · ')
        return `│ ✦ *${i + 1}.* ${r.titulo.slice(0, 60)}\n` +
            `│    ⌞ _${extra || 'sin datos'}_`
    }).join('\n')

    await m.react('✅')
    return m.reply(
        `╭─「 🔞 𝗫𝗡𝗫𝗫 · ${query.slice(0, 25)} 」${pagina > 1 ? ` _pág ${pagina}_` : ''}\n` +
        `│\n` +
        `${lista}\n` +
        `│\n` +
        `│ ✦ Descarga: *${usedPrefix}xnxxdl <numero>*\n` +
        `│ ✦ La lista dura _30 minutos_.\n` +
        `╰─────────────────`
    )
}

handler.help = ['xnxx <busqueda>', 'xnxxdl <numero>']
handler.tags = ['nsfw']
handler.command = ['xnxx', 'buscarxnxx', 'xnxxdl']

export default handler
