import fetch from 'node-fetch'
import * as cheerio from 'cheerio'
import fs from 'fs'
import path from 'path'

// /xnxx · /buscarxnxx — buscador de XNXX (scrape del HTML, sin API oficial).
// /xnxxdl <número> — descarga el resultado <número> de la última búsqueda de
// ESTE usuario en ESTE chat (caché en memoria, 30 min).
// Patrón adaptado de Megumin-Bot-MD (cmds/nsfw/xnxx.ts): scrape de
// xnxx.com/search/<q>/<página> y extracción de las URLs del player desde el
// script html5player (setVideoUrlLow/High).
//
// FIX (bug del dueño: "hace las búsquedas pero no hace las descargas"):
//   1. El `timeout` de las peticiones era la opción de node-fetch v2 — aquí hay
//      v3, que la IGNORA en silencio: una conexión lenta o colgada del CDN dejaba
//      el 🕒 para siempre sin error ni video. Ahora: AbortController + watchdog
//      de INACTIVIDAD (aborta si pasan 45s sin llegar datos, no importa cuánto
//      tarde el total mientras haya flujo).
//   2. El mp4 se bufferizaba ENTERO en RAM (40-100MB en Termux = muerte). Ahora
//      se baja en STREAMING a un archivo temporal y se manda como documento
//      desde el archivo (Baileys lo lee por su cuenta); el tmp se borra al final.
//   3. Antes de bajar: HEAD de las dos calidades — se manda la ALTA si cabe en
//      el tope, si no la MEDIA, y si ni la media cabe, error honesto con el
//      peso para que elija otro video en vez de un silencio eterno.
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36' }
const ITEMS = 10
const CACHE_MS = 30 * 60 * 1000
const TOPE_BYTES = 150 * 1024 * 1024   // tope duro de descarga (150 MB)
const INACTIVIDAD_MS = 45_000          // sin datos durante 45s → abort
const mb = (b) => (b / 1048576).toFixed(1)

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

// Pipeline puro de extracción (exportado para tests): 3 CAPAS sobre el HTML,
// la primera que traiga mp4 gana.
// CAPA 1 — el player clásico, buscado en TODA la página (el script
// "#video-player-bg > script:nth-child(6)" se mueve cuando xnxx suma/quita
// scripts y las comillas dobles también existen) + des-escape de las URLs
// que xnxx a veces manda con \u002F o \/ en vez de /.
// CAPA 2 — JSON-LD: el bloque schema.org de la página trae "contentUrl" con el
// mp4 (la calidad alta). Es INDEPENDIENTE del player: sobrevive aunque el
// html5player cambie de formato, se mueva de script o directamente no cargue.
// CAPA 3 — última red: cualquier mp4 del CDN de xnxx que aparezca en el HTML.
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

// Detector de páginas trampa (exportado para tests): HTTP 200 que NO es el
// video. Verificación anti-bot de Cloudflare, interstitial regional o página
// de video borrado servida con 200. Devuelve la causa o null si la página parece sana.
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

    // FIX (bug del dueño: "no pude extraer el mp4 (cambió el player?)"): el error
    // viejo mentía — de mi lado el player SIGUE igual, así que lo que llega a otro
    // IP/rideo es otra cosa con HTTP 200: página de verificación anti-bot, variante
    // regional o un interstitial. Detección de páginas trampa ANTES de extraer,
    // con la causa de verdad en el mensaje.
    const trampa = detectarTrampa(html)
    if (trampa) throw new Error(trampa)

    const { low, high, portada } = extraerDe(html)
    if (!low && !high) {
        // Error con DIAGNÓSTICO de verdad: qué llegó y qué tenía, para que el
        // siguiente reporte diga la causa real y no "cambió el player?" a ciegas.
        const conPlayer = /html5player/.test(html)
        const pista = conPlayer
            ? 'la página trae el player pero sin urls mp4 (formato nuevo — reporta al bot)'
            : 'la página llegó SIN el player (anti-bot o variante rara del sitio)'
        throw new Error(`no pude extraer el mp4 (${pista} — llegaron ${(html.length / 1024).toFixed(0)} KB)`)
    }
    return { low, high, portada }
}

// Tamaño de un archivo por HEAD (0 si el servidor no lo dice)
const tamanoDe = async (url) => {
    if (!url) return 0
    try {
        const res = await fetch(url, { method: 'HEAD', headers: HEADERS, signal: AbortSignal.timeout(15_000) })
        if (res.ok) return parseInt(res.headers.get('content-length') || '0', 10) || 0
    } catch { }
    return 0
}

// Descarga en STREAMING a archivo: cero buffers gigantes en RAM (Termux-friendly).
// Aborta si la conexión se queda colgada (watchdog de inactividad).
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

// carpeta temporal del bot (la crea si no existe)
const tmpDir = () => {
    const d = path.join(process.cwd(), 'tmp', 'xnxx')
    try { fs.mkdirSync(d, { recursive: true }) } catch { }
    return d
}

// caché por chat+usuario (clave normalizada sin :device)
const claveDe = (m) => `${m.chat.split(':')[0]}_${m.sender.split(':')[0]}`
const limpiarCache = () => {
    const ahora = Date.now()
    for (const [k, v] of global.__xnxxCache || []) {
        if (ahora - v.ts > CACHE_MS) global.__xnxxCache.delete(k)
    }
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

        const archivo = path.join(tmpDir(), `x_${Date.now()}_${num}.mp4`)
        try {
            const { low, high, portada } = await descargarXnxx(elegido.url)
            const [tAlta, tMedia] = await Promise.all([tamanoDe(high), tamanoDe(low)])

            // elegir calidad: alta si cabe, media si la alta no cabe, error honesto si ni una
            let mp4 = null, calidad = ''
            if (high && tAlta && tAlta <= TOPE_BYTES) { mp4 = high; calidad = `${mb(tAlta)} MB · calidad alta` }
            else if (low && tMedia && tMedia <= TOPE_BYTES) { mp4 = low; calidad = `${mb(tMedia)} MB · calidad media` }
            else if (high && tAlta) {
                await m.react('❌')
                return m.reply(`ꕤ Ese video pesa *${mb(tAlta)} MB* — muy grande para mandarlo por WhatsApp.\n> Elige otro más corto de la lista.`)
            } else if (low && tMedia) {
                await m.react('❌')
                return m.reply(`ꕤ Ese video pesa *${mb(tMedia)} MB* — muy grande para mandarlo por WhatsApp.\n> Elige otro más corto de la lista.`)
            } else {
                mp4 = high || low // sin content-length: intentar igual con watchdog
                calidad = 'peso desconocido'
            }

            await m.reply(`ꕤ Bajando el video (*${calidad}*)...\n> En archivos pesados esto tarda un buen rato — no repitas el comando.`)

            const bytes = await bajarAArchivo(mp4, archivo)
            if (!bytes) throw new Error('la descarga terminó vacía')

            let miniatura
            if (portada) {
                try {
                    const thumbBuf = await bufferDe(portada, 15_000)
                    if (thumbBuf.byteLength < 8_000_000) miniatura = Buffer.from(thumbBuf)
                } catch { }
            }

            await conn.sendMessage(m.chat, {
                document: { url: archivo },
                mimetype: 'video/mp4',
                fileName: `${(elegido.titulo || 'xnxx').replace(/[^a-z0-9]/gi, '_').slice(0, 60)}.mp4`,
                ...(miniatura ? { jpegThumbnail: miniatura } : {}),
                caption: `ꕤ *${elegido.titulo.slice(0, 80)}*\n> ${elegido.duracion || '—'} · ${elegido.vistas || '—'} · ${elegido.resolucion || '—'} · ${mb(bytes)} MB`
            }, { quoted: m })
            await m.react('✅')
        } catch (e) {
            console.error('xnxxdl:', e?.message || e)
            await m.react('❌')
            return m.reply(`ꕤ No se pudo descargar el video.\n> ${String(e?.message || e).slice(0, 120)}`)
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
