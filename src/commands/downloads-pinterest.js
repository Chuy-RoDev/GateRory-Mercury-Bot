import axios from 'axios'
import * as cheerio from 'cheerio' // FIX: cheerio 1.2 ya no tiene export default en ESM (solo { load })
import { sticker } from '../../lib/sticker.js'
import { ffmpeg } from '../../lib/converter.js'

// ── Variedad REAL entre búsquedas (fix del owner: "busqué 8 veces y salieron
// los mismos 10, ni una imagen diferente") ──
// Medido contra la API real: para un mismo query el pool es FIJO (~16-18) y
// el parámetro offset devuelve el MISMO conjunto reordenado (offset 16/32/48
// → 0 ids nuevos). El sort(() => 0.5 - random) de antes ni siquiera barajaba
// de verdad (sesgado, con listas cortas el orden apenas cambia). Lo que SÍ
// trae imágenes nuevas son las VARIANTES del query: 'gatos' + 'gatito' +
// 'gatos graciosos'... → 83 imágenes únicas en 8 búsquedas (vs 16 antes).
// Ahora cada búsqueda del mismo tema:
//  1) rota VARIANTES del query (singular/plural y palabras que suman contexto)
//     — cada una golpea un pool distinto de Pinterest de verdad;
//  2) mezcla con Fisher-Yates real;
//  3) evita repetir imágenes ya MANDADAS de ese tema (memoria por query).
const variantesQuery = (q) => {
    const base = q.trim()
    const sinUltimaS = base.length > 3 && /s$/i.test(base) ? base.slice(0, -1) : base + 's'
    const set = new Set([base, sinUltimaS])
    return [...set]
}
// Palabras de variedad orientadas a ESTILO (fanart, anime, ilustración...): los
// adjetivos genéricos (bonitos, lindos...) y 'pfp/icon' solos traían fotos de
// personas reales. Cada una abre un pool distinto de Pinterest.
const variedadExtra = ['fanart', 'anime', 'ilustración', 'chibi', 'dibujo', 'estilo anime', 'fan art', 'aesthetic', 'pixel art', 'digital art']
const estadoPin = new Map() // query base -> { vueltas, mandadas: Set<url> }
function siguienteVariante(query) {
    const st = estadoPin.get(query) || { vueltas: 0, mandadas: new Set() }
    const variantes = variantesQuery(query)
    // vuelta 0 y 1: el query tal cual y su singular/plural; de la 2 en adelante
    // se le suman palabras de variedad (cada una es un pool DISTINTO de Pinterest)
    if (st.vueltas < variantes.length) {
        const v = variantes[st.vueltas]
        st.vueltas++
        estadoPin.set(query, st)
        return v
    }
    const extra = variedadExtra[(st.vueltas - variantes.length) % variedadExtra.length]
    st.vueltas++
    estadoPin.set(query, st)
    return `${query} ${extra}`
}
function fisherYates(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return arr
}

let handler = async (m, { conn, text, args, usedPrefix }) => {
    if (!text) return m.reply(`ꕤ Por favor, ingresa lo que deseas buscar por Pinterest.\n> Tip: agrega .s al final para recibir stickers.`)

    // Detectar sufijo .s al final (modo sticker, case-insensitive)
    const wantsSticker = /\.s$/i.test(text.trim())
    const query = text.trim().replace(/\.s$/i, '').trim()

    if (!query) return m.reply(`ꕤ Escribe algo para buscar en Pinterest.`)

    try {
        if (query.includes("https://")) {
            let i = await dl(query)
            // FIX: dl() devuelve { msg } cuando falla; antes i.download.includes lanzaba
            // TypeError y el usuario veía "Se ha producido un problema" sin contexto.
            if (i.msg || !i.download) return m.reply(`ꕥ ${i.msg || 'No pude descargar ese pin, inténtalo de nuevo.'}`)
            // FIX: antes se detectaba "video" solo si la URL terminaba en .mp4; un GIF se
            // enviaba como imagen (no se veía animado) y un m3u8/webm explotaba igual.
            await sendPinMedia(conn, m, i.download, i.title)
        } else {
            // 1º alyacore (API estable), 2º el scrape clásico como reserva.
            // Cada repetición del mismo tema rota la VARIANTE del query (pool
            // distinto de Pinterest de verdad) y esquiva las imágenes ya mandadas.
            const estadoQuery = estadoPin.get(query) || { vueltas: 0, mandadas: new Set() }
            let results = []
            let varianteUsada = query
            for (let intento = 0; intento < 3 && results.length < 10; intento++) {
                varianteUsada = siguienteVariante(query)
                try {
                    const r = await axios.get(`https://api.alyacore.xyz/search/pinterest?query=${encodeURIComponent(varianteUsada)}&key=LUFFY-FIX67`, { timeout: 25000, headers: { 'User-Agent': 'Mozilla/5.0' }, validateStatus: () => true })
                    if (r.data?.status && Array.isArray(r.data.data)) {
                        const mapeados = r.data.data.map(x => ({ image_large_url: x.hd || x.mini })).filter(x => /^https?:\/\//.test(x.image_large_url || ''))
                        // fuera las que ya se mandaron de este tema
                        const frescas = mapeados.filter(x => !estadoQuery.mandadas.has(x.image_large_url))
                        results.push(...(frescas.length ? frescas : mapeados)) // si todas ya salieron, se repiten (mejor eso que nada)
                    }
                } catch { }
                if (!results.length) break
            }
            if (!results.length) results = await pins(query)
            if (!results.length) {
                return m.reply(`ꕥ No se encontraron resultados para "${query}".`)
            }
            // deduplicar por URL (variantes pueden traslapar) y registrar lo mandado
            const vistos = new Set()
            results = results.filter(x => {
                if (vistos.has(x.image_large_url)) return false
                vistos.add(x.image_large_url)
                return true
            })
            estadoQuery.mandadas = new Set([...estadoQuery.mandadas, ...results.map(x => x.image_large_url)].slice(-200)) // memoria acotada
            estadoPin.set(query, estadoQuery)

            // --- MEZCLA Y SELECCIÓN DE 10 (imágenes + videos) ---
            const shuffled = fisherYates([...results])
            const maxResults = Math.min(shuffled.length, 10)
            const sel = shuffled.slice(0, maxResults)
            // FIX: los pines con video/gif llegaban filtrados (solo se tomaba images.orig,
            // o sea la miniatura). Ahora los videos se mandan aparte como video de verdad.
            const videosSel = sel.filter(x => x.video_url).slice(0, 3)
            const imagesSel = sel.filter(x => !x.video_url)

            const caption = `\`❏ Descarga - Pinterest\`\n──────────────────\n> ✰ *Tema:* ${query}\n> ✧ Encontré ${imagesSel.length} ${wantsSticker ? 'stickers' : 'imágenes'}${videosSel.length ? ` y ${videosSel.length} video${videosSel.length > 1 ? 's' : ''}` : ''} aleatorios para ti.`

            if (wantsSticker) {
                // Modo sticker: los videos no se pueden convertir con el método del bot, solo imágenes
                if (!imagesSel.length) return m.reply(`ꕤ Solo encontré videos para ese tema y no se pueden hacer stickers. Prueba con otro término.`)
                await conn.sendMessage(m.chat, { text: caption }, { quoted: m })

                const pack = global.packsticker
                const author = global.packsticker2

                let enviados = 0
                for (const media of imagesSel) {
                    try {
                        const res = await axios.get(media.image_large_url, {
                            responseType: 'arraybuffer',
                            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
                        })
                        const buffer = Buffer.from(res.data)
                        const stickerBuffer = await sticker(buffer, false, pack, author)
                        if (stickerBuffer && Buffer.isBuffer(stickerBuffer)) {
                            await conn.sendMessage(m.chat, { sticker: stickerBuffer }, { quoted: m })
                            enviados++
                            await new Promise(r => setTimeout(r, 1200))
                        }
                    } catch (e) {
                        continue
                    }
                }

                if (enviados === 0) return m.reply(`ꕤ No pude convertir ninguna imagen a sticker, intenta de nuevo.`)
            } else {
                // FIX: sendSylphy lanza RangeError con 1 sola imagen (mínimo 2) y además
                // IGNORA options.caption (solo usa medias[i].caption). Casos cubiertos:
                // 1 resultado → envío simple con caption; álbum → caption en el primer media.
                if (imagesSel.length === 1) {
                    await conn.sendMessage(m.chat, { image: { url: imagesSel[0].image_large_url }, caption }, { quoted: m })
                } else if (imagesSel.length > 1) {
                    const medias = imagesSel.map(x => ({ type: 'image', data: { url: x.image_large_url } }))
                    medias[0].caption = caption
                    await conn.sendSylphy(m.chat, medias, { quoted: m })
                } else {
                    // solo videos: el caption va como texto antes de los videos
                    await conn.sendMessage(m.chat, { text: caption }, { quoted: m })
                }
                // los videos salen uno a uno (WhatsApp no mezcla video en álbum de imágenes)
                for (const v of videosSel) {
                    try {
                        await sendPinMedia(conn, m, v.video_url, v.title || '')
                        await new Promise(r => setTimeout(r, 1500))
                    } catch { continue }
                }
            }
        }
    } catch (e) {
        m.reply(`⚠︎ Se ha producido un problema.\n\n` + e)
    }
}

handler.help = ['pinterest']
handler.command = ['pinterest', 'pin']
handler.tags = ["descargas"]
handler.group = true

export default handler
export { sendPinMedia, isVideoUrl }

// --- FUNCIONES AUXILIARES ---

const VIDEO_RE = /\.(mp4|mov|webm|m4v|3gp|mkv)(\?|#|$)/i
const GIF_RE = /\.gif(\?|#|$)/i

function isVideoUrl(u) {
    return VIDEO_RE.test(u || '')
}

// FIX: envía el pin según su tipo real. Videos por URL, GIFs descargados y
// convertidos a mp4 con ffmpeg (gifPlayback: true para que WhatsApp los
// reproduciga en loop como gif), el resto como imagen.
async function sendPinMedia(conn, m, url, title = '') {
    if (GIF_RE.test(url)) {
        try {
            const res = await axios.get(url, { responseType: 'arraybuffer', headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 30000 })
            // mp4 silencioso compatible con WhatsApp: yuv420p + faststart + dimensiones pares
            const out = await ffmpeg(Buffer.from(res.data), [
                '-r', '20',
                '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
                '-movflags', 'faststart',
                '-c:v', 'libx264', '-preset', 'fast', '-crf', '24', '-an',
            ], 'gif', 'mp4')
            try {
                await conn.sendMessage(m.chat, { video: out.data, gifPlayback: true, mimetype: 'video/mp4', caption: title || undefined }, { quoted: m })
            } finally {
                await out.delete?.()
            }
            return
        } catch {
            return m.reply(`ꕥ El pin es un GIF y no pude convertirlo a video. Inténtalo de nuevo.`)
        }
    }
    if (isVideoUrl(url)) {
        await conn.sendMessage(m.chat, { video: { url }, mimetype: 'video/mp4', caption: title || undefined }, { quoted: m })
        return
    }
    // HLS: WhatsApp no lo reproduce; mejor un aviso claro que una imagen rota
    if (/\.m3u8(\?|#|$)/i.test(url)) return m.reply(`ꕥ Ese pin es un video en formato HLS que WhatsApp no puede reproducir. Prueba con otro enlace.`)
    await conn.sendMessage(m.chat, { image: { url }, caption: title || undefined }, { quoted: m })
}

// --- LAS FUNCIONES SIGUIENTES SE MANTIENEN EXACTAMENTE IGUAL ---
async function getPinInfo(imageData) {
    try {
        if (imageData.pinner) {
            return {
                user: `*${imageData.pinner.full_name || imageData.pinner.username}* (${imageData.pinner.username || 'N/A'})`,
                title: `*${imageData.title || imageData.grid_title || 'Sin título'}*`,
                board: `*${imageData.board?.name || 'Tablero no disponible'}*`,
                link: imageData.url || `https://pinterest.com/pin/${imageData.id}/`
            }
        }
        return { user: '*Información no disponible*', title: '*Sin título*', board: '*Tablero no disponible*', link: '#' }
    } catch (error) {
        return { user: '*Información no disponible*', title: '*Sin título*', board: '*Tablero no disponible*', link: '#' }
    }
}

async function dl(url) {
    try {
        let res = await axios.get(url, { headers: { "User-Agent": "Mozilla/5.0" } }).catch(e => e.response)
        let $ = cheerio.load(res.data)
        let tag = $('script[data-test-id="video-snippet"]')
        if (tag.length) {
            let result = JSON.parse(tag.text())
            return { title: result.name, download: result.contentUrl }
        } else {
            let json = JSON.parse($("script[data-relay-response='true']").eq(0).text())
            let result = json.response.data["v3GetPinQuery"].data
            return { title: result.title, download: result.imageLargeUrl }
        }
    } catch {
        return { msg: "Error, inténtalo de nuevo más tarde" }
    }
}

const pins = async (judul) => {
    const link = `https://id.pinterest.com/resource/BaseSearchResource/get/?source_url=%2Fsearch%2Fpins%2F%3Fq%3D${encodeURIComponent(judul)}%26rs%3Dtyped&data=%7B%22options%22%3A%7B%22applied_unified_filters%22%3Anull%2C%22appliedProductFilters%22%3A%22---%22%2C%22article%22%3Anull%2C%22auto_correction_disabled%22%3Afalse%2C%22corpus%22%3Anull%2C%22customized_rerank_type%22%3Anull%2C%22domains%22%3Anull%2C%22dynamicPageSizeExpGroup%22%3A%22control%22%2C%22filters%22%3Anull%2C%22journey_depth%22%3Anull%2C%22page_size%22%3Anull%2C%22price_max%22%3Anull%2C%22price_min%22%3Anull%2C%22query_pin_sigs%22%3Anull%2C%22query%22%3A%22${encodeURIComponent(judul)}%22%2C%22redux_normalize_feed%22%3Atrue%2C%22request_params%22%3Anull%2C%22rs%22%3A%22typed%22%2C%22scope%22%3A%22pins%22%2C%22selected_one_bar_modules%22%3Anull%2C%22seoDrawerEnabled%22%3Afalse%2C%22source_id%22%3Anull%2C%22source_module_id%22%3Anull%2C%22source_url%22%3A%22%2Fsearch%2Fpins%2F%3Fq%3D${encodeURIComponent(judul)}%26rs%3Dtyped%22%2C%22top_pin_id%22%3Anull%2C%22top_pin_ids%22%3Anull%7D%2C%22context%22%3A%7B%7D%7D`
    const headers = {
        'accept': 'application/json, text/javascript, */*; q=0.01',
        'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        'priority': 'u=1, i',
        'referer': 'https://id.pinterest.com/',
        'screen-dpr': '1',
        'sec-ch-ua': '"Not(A:Brand";v="99", "Google Chrome";v="133", "Chromium";v="133")',
        'sec-ch-ua-full-version-list': '"Not(A:Brand";v="99.0.0.0", "Google Chrome";v="133.0.6943.142", "Chromium";v="133.0.6943.142")',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-model': '""',
        'sec-ch-ua-platform': '"Windows"',
        'sec-ch-ua-platform-version': '"10.0.0"',
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
        'x-app-version': 'c056fb7',
        'x-pinterest-appstate': 'active',
        'x-pinterest-pws-handler': 'www/index.js',
        'x-pinterest-source-url': '/',
        'x-requested-with': 'XMLHttpRequest'
    }
    try {
        const res = await axios.get(link, { headers })
        if (res.data && res.data.resource_response && res.data.resource_response.data && res.data.resource_response.data.results) {
            // FIX: además de la imagen (miniatura si es video), extrae el mp4 real del
            // pin desde videos.video_list (ignora HLS .m3u8, que WhatsApp no reproduce).
            return res.data.resource_response.data.results.map(item => {
                const vlist = item.videos?.video_list || {}
                const mp4 = Object.values(vlist).map(v => v?.url).find(u => /\.mp4(\?|#|$)/i.test(u || '')) || null
                const out = {
                    image_large_url: item.images?.orig?.url || null,
                    video_url: mp4,
                    pinner: item.pinner,
                    title: item.title,
                    board: item.board,
                    id: item.id,
                    url: item.url
                }
                if (out.video_url || out.image_large_url) return out
                return null
            }).filter(img => img !== null)
        }
        return []
    } catch (error) {
        return []
    }
}