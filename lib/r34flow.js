// ─────────────────────────────────────────────────────────────
//  MOTOR /r34 — REHECHO DESDE 0 (v2, pedido del dueño)
//  La idea del dueño: /r34 <tag> pregunta QUÉ QUIERES VER (videos/imagenes/
//  mixto), corre TODO el proceso y al final (en privado) eliges a qué grupo
//  enviarlo. 0 resultados → lista de tags parecidos. ANTI-IA siempre.
//
//  Las respuestas del flujo tienen DOS rutas que comparten ESTE motor
//  (manejarRespuesta):
//    · RUTA 1 — número/respuesta suelta → _r34flow.js (before)
//    · RUTA 2 — /r34 <respuesta>        → nsfw-rule34.js (pasa por el mismo
//      camino que el comando, funciona aunque el before no se ejecute)
// ─────────────────────────────────────────────────────────────
import fs from 'fs'
import path from 'path'
import fetch from 'node-fetch'

const API_KEY = "a4e807dd6d4c9e55768772996946e4074030ec02c49049d291e5edb8808a97b004190660b4b36c3d21699144c823ad93491d066e73682a632a38f9b6c3cf951b"
const USER_ID = "5753302"

// FILTRO ANTI-IA: funciona como el toggle "Filter AI posts" de la web, pero
// DENTRO del bot y SIEMPRE activo — la query ya NO lleva tags negados
// (-ai_generated etc.): se busca limpio y cada post se revisa tag por tag.
// El patrón es por PREFIJO para no dar falsos positivos ("red_hair" contiene
// "ai" pero no empieza con él). Calibrado en vivo: el patrón viejo dejaba
// pasar variantes como "aianoart" (19 de 250 posts de un personaje).
const PATRON_TAG_IA = /^(ai$|ai[-_]|aiart|aigenerat|aianoart|generat|novelai|novel[-_]ai|stable[-_]diffusion|midjourney|dall[-_]?e|artificial|open[-_]?ai|comfyui|niji($|[-_.])|tensor[-_]?art|pixai|bing[-_]?ai|pony[-_]?diffusion)/i

const tieneIA = (post) => {
    const tags = Array.isArray(post?.tags) ? post.tags : String(post?.tags || '').split(/[\s,]+/).filter(Boolean)
    return tags.some(t => PATRON_TAG_IA.test(t))
}

// ── FILTRO ANTI-ASCO (petición del dueño: "aveces salen videos de las waifus
// tirándose pedos :skull: Eso sí necesita filtro") ──
// Familia de pedos (fart/brap/gassy) + escatológicos (scat/poop/shit/feces)
// + vómito. Mismo mecanismo que el anti-IA: el post que lleve alguno de estos
// tags NI se cuenta NI se manda — y buscar uno de estos tags directo también
// queda bloqueado (esTagProhibido). El límite (?:^|[_-]) ... (?:$|[_-]) cubre
// variantes compuestas (face_farting, farting_on_face, scat_play) SIN falsos
// positivos: "farther" no matchea (tras "fart" viene "her") y "scathach"
// (personaje de Fate) tampoco (tras "scat" viene "hach").
const PATRON_ASCO = /(?:^|[_-])(farts?|farting|farted|braps?|brapping|gassy|gas_fetish|scats?|scatting|shits?|shitting|shitty|poops?|pooping|poopy|feces|fecal|defecat\w*|diarrh\w*|vomits?|vomiting|queefs?)(?:$|[_-])/i

const esAsqueroso = (post) => {
    const tags = Array.isArray(post?.tags) ? post.tags : String(post?.tags || '').split(/[\s,]+/).filter(Boolean)
    return tags.some(t => PATRON_ASCO.test(t))
}

// BLOQUEO DURO DE MENORES/PROHIBIDO (seguridad, NO negociable): el dueño fue
// tajante — nada de menores, y pidió filtros que NINGÚN otro dev quiso poner.
// Esto NO es un toggle ni una lista editable: vive en el motor y cubre TODO
// camino (comando, autoresolución, menú de parecidos, lista y cola). Si un tag
// huele a menor, a contenido prohibido o (petición del dueño) a asco — pedos,
// escatológicos, vómito — no se busca, no se sugiere y no se resuelve — ni en
// privado, ni en grupo, ni con otro formato.
// Por límites de palabra: "lollipop" y "kidnapped" NO disparan; "kid_buu" SÍ.
const PATRON_MENORES = /(^|[^a-z])(loli|lolicon|shota|shotacon|toddler|child|children|kid|kids|preteen|preteens|underage|minor|minors|cp|kindergarten|kinder|elementary|middle_?school|teen|teens|teenager|teenagers|adolescent|school_?girl|school_?boy|jk|js|jd)([^a-z]|$)/i

const esTagProhibido = (tag) => {
    const t = String(tag || '').toLowerCase().replace(/[\s-]+/g, '_')
    return PATRON_MENORES.test(t) || PATRON_ASCO.test(t)
}

// ── CONTEO HONESTO (fix del dueño) ──
// Los tres números que veía el dueño en arlecchino no coincidían NUNCA:
//   · el menú mostraba el total del autocomplete (10.007, IA incluida),
//   · la búsqueda mostraba el tope de fetch (300),
//   · y la web con filtro IA otro número distinto (~1.000).
// Ahora el conteo sale del servidor con las MISMAS negaciones con que
// filtra el bot (anti-IA + anti-asco): query limit=1 que solo lee el atributo
// count del XML (rapidísima) + caché de 5 min por tag para no martillar la API
// en los menús. Probado en vivo: arlecchino_(genshin_impact) 10.007 → ~4.000
// sin IA → ~4.026 menos asco — un solo número y siempre el mismo.
const NEG_IA = ['-ai_generated', '-ai_art', '-ai_artwork', '-ai_assisted', '-ai', '-aianoart', '-aiart', '-ai_created', '-ai-created', '-novelai', '-novel_ai', '-stable_diffusion', '-midjourney', '-dall-e', '-artificial_intelligence', '-openai', '-comfyui', '-niji', '-tensor_art', '-pixai', '-bing_ai', '-pony_diffusion']
const NEG_ASCO = ['-fart', '-farting', '-fart_fetish', '-face_farting', '-farting_on_face', '-brap', '-gassy', '-scat', '-shitting', '-pooping', '-poop', '-shit', '-feces', '-defecation', '-diarrhea', '-vomit', '-vomiting', '-queef']
const CACHE_CONTEOS = new Map()
const contarPosts = async (tags) => {
    const clave = String(tags || '').trim().toLowerCase().replace(/\s+/g, '_')
    if (!clave || esTagProhibido(clave)) return 0
    const cacheado = CACHE_CONTEOS.get(clave)
    if (cacheado && Date.now() - cacheado.ts < 5 * 60 * 1000) return cacheado.n
    try {
        const url = `https://api.rule34.xxx/index.php?page=dapi&s=post&q=index&limit=1&tags=${encodeURIComponent(`${clave} ${[...NEG_IA, ...NEG_ASCO].join(' ')}`)}&api_key=${API_KEY}&user_id=${USER_ID}`
        const res = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept': 'application/xml' },
            signal: AbortSignal.timeout(20000)
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const xml = await res.text()
        const m = xml.match(/<posts count="(\d+)"/)
        const n = m ? parseInt(m[1], 10) : 0
        if (CACHE_CONTEOS.size > 300) CACHE_CONTEOS.clear()
        CACHE_CONTEOS.set(clave, { n, ts: Date.now() })
        return n
    } catch { return 0 }
}

// Pinta los candidatos de un menú con el conteo honesto (en paralelo, tope
// CANDIDATOS_MENU para no hacer más llamadas que las necesarias). Si la API
// de conteo falla, se queda el conteo que traía (mejor algo que nada).
const conConteosHonestos = async (candidatos) => {
    const lista = (candidatos || []).slice(0, Math.max(CANDIDATOS_MENU, 7))
    const conteos = await Promise.all(lista.map(c => contarPosts(c.tag).catch(() => 0)))
    lista.forEach((c, i) => { if (conteos[i]) c.count = conteos[i] })
    return candidatos
}

// La API responde HTTP 200 con cuerpo vacío cuando el tag no existe:
// cuerpo vacío = sin resultados (no explotar el JSON.parse).
// QUERY LIMPIA (pedido del dueño): sin tags negados — el anti-IA es el
// filtro local tieneIA() que corre sobre cada resultado.
// PAGINACIÓN: por defecto solo 1 página (rápido, para resolver/verificar un
// tag). La búsqueda real pide más páginas con { paginas, objetivo } porque el
// PRIMER bloque de 600 de un tag grande trae pocos posts sin IA (el flood de
// IA es lo más nuevo): en mavuika la página 0 daba 99 sin IA — el origen del
// conteo pobre que reportó el dueño — y la biblioteca sigue (página 1: +84,
// página 2: +158). Se corta al agotar el tag o al llegar al objetivo.
const PAGINA = 600
const fetchPosts = async (tags, opts = {}) => {
    // choke point del bloqueo: sin posts para tags prohibidos, pase lo que pase
    if (esTagProhibido(tags)) return []
    const { paginas = 1, objetivo = 300 } = opts
    const vistos = new Set()
    const out = []
    for (let pid = 0; pid < paginas; pid++) {
        try {
            const url = `https://api.rule34.xxx/index.php?page=dapi&s=post&q=index&json=1&limit=${PAGINA}&pid=${pid}&tags=${encodeURIComponent(tags)}&api_key=${API_KEY}&user_id=${USER_ID}`
            const res = await fetch(url, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept': 'application/json' },
                signal: AbortSignal.timeout(30000)
            })
            if (!res.ok) break
            const text = await res.text()
            if (!text || !text.trim()) break
            const json = JSON.parse(text)
            const posts = Array.isArray(json) ? json : json?.post || json?.data || []
            for (const p of posts) {
                if (vistos.has(p.id)) continue
                vistos.add(p.id)
                // anti-IA y anti-asco: mismo filtro para lo que se cuenta y lo que se manda
                if (!tieneIA(p) && !esAsqueroso(p)) out.push(p)
            }
            if (posts.length < PAGINA) break   // el tag se agotó
            if (out.length >= objetivo) break  // ya hay suficiente sin IA
        } catch { break }
    }
    return out
}

// AUTORESOLVE: convierte lo que escribió el usuario en el tag REAL de Rule34.
// "mavuika" a secas tiene ~50 posts y TODOS son IA → 0 resultados útiles, y el
// personaje real vive en "mavuika_(genshin_impact)" (5880 posts). Primero se
// prueba el tag tal cual (directo: true — no hay nada que decidir); si no da
// nada, se pregunta al autocomplete y se prueban sus mejores candidatos
// (ordenados por nº de posts) hasta que uno tenga resultados sin IA.
// Devuelve { tag, posts, directo, candidatos }: con directo=false el comando
// muestra el MENÚ DE TAGS CON CONTEOS para que el dueño elija (el #1 es el
// que más tiene). null si nada tiene resultados.
const resolverTag = async (entrada) => {
    const limpia = (entrada || '').trim().toLowerCase().replace(/\s+/g, '_')
    if (!limpia) return null
    // bloqueo antes de tocar la API: ni directo, ni autocomplete, nada
    if (esTagProhibido(limpia)) return null
    const directos = await fetchPosts(limpia)
    if (directos.length) return { tag: limpia, posts: directos, directo: true, candidatos: [] }
    const candidatos = await suggestTags(limpia)
    const ordenados = [...candidatos].sort((a, b) => (b.count || 0) - (a.count || 0))
    const preferidos = ordenados.filter(c => c.tag.startsWith(limpia))
    const probados = new Set([limpia])
    for (const c of [...preferidos, ...ordenados]) {
        if (probados.has(c.tag)) continue
        probados.add(c.tag)
        if (probados.size > 4) break
        const posts = await fetchPosts(c.tag)
        if (posts.length) return { tag: c.tag, posts, directo: false, candidatos: ordenados }
    }
    return null
}

// Autocomplete de Rule34 para "tags parecidos". El endpoint devuelve basura:
// valores con "\r\n" LITERALES (texto, no saltos), tags que no existen y
// duplicados → se corta en la primera línea, se valida, se deduplica y se
// excluyen tags de IA (elegirlos solo lleva a un menú vacío).
const suggestTags = async (q) => {
    const query = (q || '').trim().toLowerCase().replace(/\s+/g, '_')
    if (!query) return []
    const intentos = [query]
    const primera = query.split('_')[0]
    if (primera && primera !== query) intentos.push(primera)
    const vistos = new Set()
    const out = []
    for (const intento of intentos) {
        try {
            const res = await fetch(`https://api.rule34.xxx/autocomplete.php?q=${encodeURIComponent(intento)}`, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(30000)
            })
            if (!res.ok) continue
            const text = await res.text()
            if (!text || !text.trim()) continue
            const json = JSON.parse(text)
            if (!Array.isArray(json) || !json.length) continue
            for (const x of json) {
                const match = /\((\d+)\)\s*$/.exec(x.label || '')
                const count = match ? parseInt(match[1], 10) : 0
                const tag = String(x.value || x.label || '').split(/\\r|\\n|\r|\n/)[0].trim()
                if (!tag || /\s/.test(tag) || /\\/.test(tag) || tag.length > 64) continue
                if (PATRON_TAG_IA.test(tag)) continue
                if (esTagProhibido(tag)) continue   // menores/prohibido: ni sugerido se ofrece
                if (vistos.has(tag)) continue
                vistos.add(tag)
                out.push({ tag, count })
                if (out.length >= 10) break
            }
            if (out.length) return out
        } catch { /* intenta el siguiente intento */ }
    }
    return out
}

// ── límites del dueño ──
const CAPS = { video: 50, imagen: 50, mixto: 25 }
const EXT_VIDEO = ['mp4', 'webm', 'mov', 'm4v']
const EXT_IMAGEN = ['jpg', 'jpeg', 'png', 'gif']

const esVideo = (post) => {
    const fileUrl = post?.file_url || post?.sample_url || post?.preview_url
    if (!fileUrl || typeof fileUrl !== 'string') return false
    const cleanUrl = fileUrl.split('?')[0]
    const ext = (post?.file_ext || cleanUrl.split('.').pop() || '').toLowerCase()
    return EXT_VIDEO.includes(ext) || /\.mp4$/i.test(cleanUrl)
}

const esImagen = (post) => {
    const fileUrl = post?.file_url || post?.sample_url || post?.preview_url
    if (!fileUrl || typeof fileUrl !== 'string') return false
    const cleanUrl = fileUrl.split('?')[0]
    const ext = (post?.file_ext || cleanUrl.split('.').pop() || '').toLowerCase()
    return EXT_IMAGEN.includes(ext) || /\.(jpe?g|png|gif)$/i.test(cleanUrl)
}

// ── regla del dueño: NADA de videos de menos de 10 segundos ──
// El dapi NO devuelve duration (ni file_ext), así que se lee del propio
// archivo: petición por rango (256KB al inicio; si el moov no está ahí,
// 256KB al final) y parseo del átomo mvhd. Probado en vivo: 40/40 videos
// parseados, ~0.15s por video. Duración desconocida (webm, servidor que
// ignora rangos...) → el video SE QUEDA, no se pierde contenido.
const MIN_SEGUNDOS_VIDEO = 10

const duracionMP4 = async (url) => {
    const leer = async (rango) => {
        const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Range: rango }, signal: AbortSignal.timeout(15000) })
        if (res.status !== 206) { try { res.body?.destroy?.() } catch {} return null }
        return Buffer.from(await res.arrayBuffer())
    }
    const parsea = (buf) => {
        const idx = buf.indexOf('mvhd', 0, 'ascii')
        if (idx < 0 || idx + 40 > buf.length) return null
        const version = buf[idx + 4]
        if (version === 1) {
            const ts = buf.readUInt32BE(idx + 24), dur = Number(buf.readBigUInt64BE(idx + 28))
            return ts > 0 ? dur / ts : null
        }
        const ts = buf.readUInt32BE(idx + 16), dur = buf.readUInt32BE(idx + 20)
        return ts > 0 ? dur / ts : null
    }
    const valida = (s) => (s && s > 0.3 && s < 21600) ? s : null
    try {
        const front = await leer('bytes=0-262143')
        if (front) { const d = valida(parsea(front)); if (d) return d }
        const tail = await leer('bytes=-262144')
        if (tail) { const d = valida(parsea(tail)); if (d) return d }
        return null
    } catch { return null }
}

const duracionDe = (post) => {
    const url = post?.file_url || post?.sample_url || ''
    return /\.(mp4|m4v|mov)(\?|$)/i.test(String(url)) ? duracionMP4(url) : Promise.resolve(null)
}

const barajar = (arr) => arr.map(v => [Math.random(), v]).sort(([a], [b]) => a - b).map(([, v]) => v)

// Baraja el pool de videos y comprueba duraciones en lotes hasta llenar la
// cantidad pedida: los <10s se descartan (regla del dueño) y los de duración
// desconocida se quedan. Devuelve los posts listos para enviar.
const videosFinales = async (pool, cantidad) => {
    const barajados = barajar(pool)
    const out = []
    const LOTE = 6
    for (let i = 0; i < barajados.length && out.length < cantidad; i += LOTE) {
        const lote = barajados.slice(i, i + LOTE)
        const conDur = await Promise.all(lote.map(async (p) => ({ p, d: await duracionDe(p) })))
        for (const { p, d } of conDur) {
            if (out.length >= cantidad) break
            if (d !== null && d < MIN_SEGUNDOS_VIDEO) continue
            out.push(p)
        }
    }
    return out
}

// Respuesta de formato: acepta NÚMEROS del menú (1/2/3, cuenta por defecto) y
// palabras con cantidad opcional ("videos", "imagenes 35", "mix 10"...)
const parseFormato = (texto) => {
    const t = (texto || '').trim().toLowerCase()
    if (t === '1') return { tipo: 'video', cantidad: CAPS.video, exceso: false }
    if (t === '2') return { tipo: 'imagen', cantidad: CAPS.imagen, exceso: false }
    if (t === '3') return { tipo: 'mixto', cantidad: CAPS.mixto, exceso: false }
    const m = /^(videos?|vid|imagenes|imagen|img|mixto|mix)\s*(\d+)?$/i.exec(t)
    if (!m) return null
    const tipoRaw = m[1].toLowerCase()
    const tipo = /^(videos?|vid)$/.test(tipoRaw) ? 'video' : /^(imagenes|imagen|img)$/.test(tipoRaw) ? 'imagen' : 'mixto'
    const n = m[2] ? parseInt(m[2], 10) : null
    const cap = CAPS[tipo]
    if (n !== null && n > cap) return { tipo, cantidad: cap, exceso: true }
    return { tipo, cantidad: n ?? cap, exceso: false }
}

// Busca según el tipo y devuelve medias listas para sendSylphy (barajadas).
// PAGINACIÓN PROFUNDA (3 páginas / objetivo 300 sin IA): con 1 página el pool
// se quedaba en la ventana más nueva del tag (99 de mavuika) y faltaba TODO el
// contenido viejo. En VIDEOS se aplica además la regla <10s (videosFinales).
const buscar = async (tipo, tag, cantidad) => {
    const media = (post, t) => ({ type: t, data: { url: post.file_url || post.sample_url || post.preview_url } })
    if (tipo === 'video') {
        const posts = await fetchPosts(`${tag} video`, { paginas: 3, objetivo: 300 })
        const vids = await videosFinales(posts.filter(esVideo), cantidad)
        return { medias: vids.map(p => media(p, 'video')), imagenes: 0, videos: vids.length }
    }
    if (tipo === 'imagen') {
        const posts = await fetchPosts(tag, { paginas: 3, objetivo: 300 })
        const imgs = barajar(posts.filter(esImagen)).slice(0, cantidad)
        return { medias: imgs.map(p => media(p, 'image')), imagenes: imgs.length, videos: 0 }
    }
    const [generales, deVideo] = await Promise.all([
        fetchPosts(tag, { paginas: 3, objetivo: 300 }),
        fetchPosts(`${tag} video`, { paginas: 3, objetivo: 300 })
    ])
    const imgs = barajar(generales.filter(esImagen)).slice(0, cantidad)
    const vids = await videosFinales(deVideo.filter(esVideo), cantidad)
    const medias = [...imgs.map(p => media(p, 'image')), ...vids.map(p => media(p, 'video'))]
    return { medias, imagenes: imgs.length, videos: vids.length }
}

// ── envío con reintentos ──
// "Media upload failed on all hosts" es Baileys sin poder SUBIR los medios a
// ningún host de WhatsApp — casi siempre transitorio (ráfaga de archivos
// seguidos en la cola o red inestable); sin reintento, ese tirón saltaba el
// tag ENTERO de la cola. Reintenta 2 veces con pausa creciente antes de
// rendirse y dejar que el error suba (el catch de la cola avisa y sigue).
const ENVIO_INTENTOS = 2        // reintentos ADICIONALES tras el primer intento
let envioPausaMs = 8000         // 8s tras el 1er fallo, 16s tras el 2do
const setEnvioPausa = (ms) => { envioPausaMs = Math.max(0, ms | 0) }

// Envío: sendSylphy para álbumes (2+), sendMessage para 1. jid opcional para
// mandar a otro destino (el selector de grupos en privado).
const enviar = async (conn, m, medias, caption, jid = m.chat) => {
    if (!medias?.length) throw new Error('sin resultados')
    // FIX del crash de la cola: procesarCola llamaba con un m FALSO ({ chat: d })
    // sin .key y se pasaba tal cual como quoted — Baileys arma el contextInfo
    // leyendo quoted.key.remoteJid y reventaba con "Cannot read properties of
    // undefined (reading 'remoteJid')" en cada envío de UN solo archivo.
    // quoted SOLO si es un mensaje de verdad.
    const quoted = m?.key ? m : undefined
    for (let n = 0; ; n++) {
        try {
            if (medias.length === 1) {
                const md = medias[0]
                const payload = md.type === 'video'
                    ? { video: { url: md.data.url }, caption }
                    : { image: { url: md.data.url }, caption }
                return await conn.sendMessage(jid, payload, { quoted })
            }
            // PRECAUCIÓN anti-ban: sendSylphy manda cada archivo uno por uno con
            // `delay` ms entre relays — el delay sale del contenido del paquete
            // (imágenes 30s, vídeos 15s, mixto 15s) en vez de 0.9s fijos.
            const nImgs = medias.filter(x => x.type === 'image').length
            const delay = nImgs === medias.length ? DELAY_IMG_MS : nImgs ? DELAY_MIX_MS : DELAY_VID_MS
            return await conn.sendSylphy(jid, medias, { caption, ...(quoted ? { quoted } : {}), delay })
        } catch (e) {
            if (n >= ENVIO_INTENTOS) throw e
            await new Promise(r2 => setTimeout(r2, envioPausaMs * (n + 1)))
        }
    }
}

// ── selector de grupo destino (SOLO privado) ──
// Grupos a los que el bot puede enviar. Primero lo que ya está en memoria
// (conn.chats, sin red); si no hay NADA — en producción conn.chats suele venir
// vacío y por eso el selector de grupo nunca aparecía en privado — se le
// pregunta a Baileys con groupFetchAllParticipating (igual que owner-grupos.js).
const listaGrupos = async (conn) => {
    const vistos = new Set()
    const out = []
    const empuja = (id, subject) => {
        if (!id?.endsWith('@g.us') || vistos.has(id)) return
        vistos.add(id)
        out.push({ id, nombre: subject || id.split('@')[0] })
    }
    for (const c of Object.values(conn?.chats || {})) empuja(c?.id, c?.subject)
    if (!out.length && typeof conn?.groupFetchAllParticipating === 'function') {
        try {
            const todos = await conn.groupFetchAllParticipating()
            for (const [id, meta] of Object.entries(todos || {})) empuja(meta?.id || id, meta?.subject)
        } catch { /* sin grupos conocidos → se manda al chat actual */ }
    }
    return out
}

const textoGrupos = (grupos) => {
    // numeración "(1)" a propósito: con "1." el menú limpio puede quedar con
    // pinta de lista pegada ("Grupo Uno"/"Grupo Dos") y auto-dispararse si el
    // guard de ids propio llegara a fallar — con paréntesis la línea ya no
    // parsea como tag.
    let menu = `❀ *(0)* Aquí (este chat)\n`
    grupos.forEach((g, i) => { menu += `❀ *(${i + 1})* ${g.nombre}\n` })
    menu += `\n> Puedes elegir varios: *1,3* o *1 3*\n> Tienes *10 minutos* para responder\n> (*cancelar* para salir)`
    return menu
}

// El proceso corrió completo → en privado se pregunta a qué grupo enviar.
// Si el bot no está en ningún grupo, se manda aquí mismo y no hay paso 'grupo'.
const pedirGrupo = async (conn, m, medias, caption) => {
    if (!medias?.length) throw new Error('sin resultados')
    const grupos = await listaGrupos(conn)
    if (!grupos.length) return enviar(conn, m, medias, caption)
    setSesion(m.chat, { paso: 'grupo', medias, caption, grupos, dueno: m.sender })
    return m.reply(`ꕤ Todo listo: *${medias.length} archivo(s)* preparados... *Pervertido.*\n\n¿Y a qué grupo los envío?\n\n${textoGrupos(grupos)}`)
}

// ── sesiones (pasos interactivos), TTL 10 minutos ──
// La sesión SOLO se entrega a su dueño: clave exacta del chat o el mismo
// usuario que la creó. Está PROHIBIDO el fallback de "única sesión privada"
// (v1): con una búsqueda activa, CUALQUIER persona que le escribiera al bot
// era tomada como respuesta del flujo y recibía los menús — e incluso el
// álbum si mandaba un número (le llegó contenido NSFW a un tercero).
// El dueño siempre tiene la RUTA 2: /r34 <respuesta> por el comando.
const SESIONES = new Map()
const TTL = 10 * 60 * 1000

const getSesion = (chat) => {
    const s = SESIONES.get(chat)
    if (!s) return null
    if (Date.now() > s.expira) {
        SESIONES.delete(chat)
        return null
    }
    return s
}
const setSesion = (chat, data) => {
    SESIONES.set(chat, { ...data, expira: Date.now() + TTL })
}
const delSesion = (chat) => SESIONES.delete(chat)

const mismoUsuario = (a, b) => {
    if (!a || !b) return false
    return a === b || String(a).split('@')[0] === String(b).split('@')[0]
}
const esPrivado = (jid) => !/@g\.us$/.test(String(jid || ''))

const getSesionFlexible = (m) => {
    const chat = m?.chat
    if (!chat) return null
    const directo = getSesion(chat)
    if (directo) return { ses: directo, clave: chat }
    if (!esPrivado(chat)) return null
    const privadas = [...SESIONES.entries()].filter(([k, s]) => esPrivado(k))
    const porDueno = privadas.find(([, s]) => s.dueno && mismoUsuario(s.dueno, m?.sender))
    if (porDueno) return { ses: porDueno[1], clave: porDueno[0] }
    return null // sin dueño que coincida → NO responder nada a este chat
}

// Chequeo barato para el gate de Rory-Mercury.js: solo se salta el bloqueo
// privado si el mensaje viene del CHAT de la sesión o de su MISMO dueño.
// Un tercero (normal o @lid) nunca pasa.
const tieneSesionR34 = (chat, sender) => {
    if (getSesion(chat)) return true
    if (!esPrivado(chat)) return false
    const privadas = [...SESIONES.entries()].filter(([k, s]) => esPrivado(k))
    return privadas.some(([, s]) => s.dueno && mismoUsuario(s.dueno, sender))
}

// Borra la sesión pase lo que pase con el JID (clave exacta + privadas del dueño)
const delSesionFlexible = (m) => {
    delSesion(m?.chat)
    const chat = String(m?.chat || '')
    if (!esPrivado(chat)) return
    for (const [k, s] of [...SESIONES.entries()]) {
        if (!esPrivado(k)) continue
        if (mismoUsuario(s.dueno, m?.sender) || mismoUsuario(k, chat)) SESIONES.delete(k)
    }
}

// ─────────────────────────────────────────────────────────────
//  MODO LISTA / WIZARD (solo privado) — pedido del dueño (v3):
//  · Pegas la lista (una línea por personaje) y por CADA línea se buscan tags
//    y SIEMPRE se muestra la lista de candidatos (el nombre tal cual si existe,
//    + los parecidos del autocomplete — no importa si es parecido o si hay
//    alguno, la lista sale siempre).
//  · El dueño elige el tag (número, o escribe OTRO nombre para re-buscar),
//    luego elige qué enviar (videos/imagenes/mixto + cantidad) y SIGUE con la
//    siguiente línea. "s" salta la línea · "cancelar" sale.
//  · Al terminar la ÚLTIMA línea se elige el GRUPO destino (0 = este chat,
//    varios con "1,3") y ahí arranca la cola.
//  · Cada personaje lleva SU formato: la cola respeta lo elegido por línea.
//  · La cola SOBREVIVE reinicios (src/json/r34_colas.json) y se detiene con
//    "cola cancelar" cuando quieras.
// ─────────────────────────────────────────────────────────────
const MAX_TAGS_COLA = 25
// PRECAUCIÓN anti-ban (pedido del dueño: "si envía todo me terminan
// suspendiendo el número"): entre un paquete de tag y el siguiente hay
// MÍNIMO 10 minutos — "cada Xm" solo puede SUBIR la pausa, nunca bajarla.
const PAUSA_DEFECTO_MS = 10 * 60 * 1000
const PAUSA_MIN_MS = 10 * 60 * 1000
const PAUSA_MAX_MS = 60 * 60 * 1000
// Y DENTRO del paquete: sendSylphy manda cada archivo uno por uno con `delay`
// ms entre relays — 0.9s entre hasta 50 archivos era un patrón de spam
// directo a suspensión. El delay ahora sale del contenido: imágenes 30s.
// CAMBIO (petición del dueño): los vídeos tardaban 3 MIN entre uno y otro
// ("odio que se envíen tan lento") → 15s por video y ya; el mixto también
// baja a 15s porque ahí también van videos.
const DELAY_IMG_MS = 30 * 1000
const DELAY_VID_MS = 15 * 1000
const DELAY_MIX_MS = 15 * 1000
// FIX (#21): la cola vivía en tmp/ — el limpiador de main.js borra todo lo que
// lleve 3 minutos ahí, así que la persistencia anti-ban MORÍA en cada pausa
// larga y se perdía al reiniciar. Ahora vive en src/json/ (no se limpia).
const RUTA_COLAS = path.join(process.cwd(), 'src', 'json', 'r34_colas.json')

const COLAS = new Map() // chat privado del dueño → cola

const parseMinutos = (texto) => {
    const m = /(\d{1,2})\s*(?:m|min|minutos?)\b/i.exec(texto || '')
    if (!m) return null
    // CLAMP anti-ban: la pausa pedida se ajusta a la valla [10m, 60m] —
    // "cada 2m" se sube a 10m en silencio (los textos muestran el valor real)
    const ms = parseInt(m[1], 10) * 60 * 1000
    return Math.min(Math.max(ms, PAUSA_MIN_MS), PAUSA_MAX_MS)
}

const serializarColas = () => [...COLAS.values()].map(c => ({ ...c, timer: null }))

const guardarColas = () => {
    try {
        fs.mkdirSync(path.dirname(RUTA_COLAS), { recursive: true })
        fs.writeFileSync(RUTA_COLAS, JSON.stringify(serializarColas(), null, 1))
    } catch (e) { console.error('[r34-cola] no pude guardar:', e?.message || e) }
}

const cargarColas = () => {
    try {
        const arr = JSON.parse(fs.readFileSync(RUTA_COLAS, 'utf8'))
        if (Array.isArray(arr)) for (const q of arr) if (q?.chat) {
            q.timer = null
            // colas guardadas con la pausa vieja (< 10m): subidas al mínimo
            // anti-ban AL REANUDAR — la cola en curso del dueño se corrige sola
            if (!q.intervaloMs || q.intervaloMs < PAUSA_MIN_MS) q.intervaloMs = PAUSA_MIN_MS
            COLAS.set(q.chat, q)
        }
    } catch { /* sin colas guardadas: primera vez o tmp limpio */ }
}

// Lista válida: 2+ líneas cortas, cada una con pinta de tag y sin prefijo.
// TOLERANTE (pedido del dueño): aguanta numeración ("1.", "2)", "3 -"),
// viñetas ("- ", "• ", "* ", "#"), negritas de WhatsApp, emojis y líneas
// basura en medio (números sueltos, separadores) — esas líneas se SALTAN y
// la lista sigue. Los repetidos se quitan solos. Si solo quedan 2 líneas,
// al menos una debe llevar espacio/guión bajo (así "hola\nbot" NO dispara).
const LINEA_TAG = /^[a-z0-9_]{2,40}(?:[ _][a-z0-9_]{1,30})?$/i

// Limpia UNA línea de lista y devuelve el tag, o null si es basura.
const limpiarLinea = (l) => {
    let t = String(l || '').replace(/\s+/g, ' ').trim()
    if (!t || /https?:\/\//i.test(t)) return null
    t = t.replace(/^\d{1,3}\s*[.):\-–]\s*/, '')        // "1."  "2)"  "3 -"
    t = t.replace(/^[•*#>\-–]+\s*/, '')                // viñetas y adornos
    t = t.replace(/\p{Extended_Pictographic}/gu, '')   // emojis
    t = t.replace(/[*_~`]/g, '').trim()                // formato de WhatsApp
    t = t.replace(/[.,;:)\]\-–!¡?¿]+$/, '').trim()     // puntuación final
    if (!t || /^[\d\s.):\-–]+$/.test(t)) return null   // vacío o puro número
    if (!LINEA_TAG.test(t)) return null
    return t
}

const parsearLista = (texto) => {
    const crudo = String(texto || '').trim()
    if (!crudo || !crudo.includes('\n')) return null
    const primera = crudo.split('\n')[0].trim()
    const prefList = Array.isArray(global.prefix) ? global.prefix : [global.prefix || '.']
    if (prefList.some(p => p instanceof RegExp ? p.test(primera) : primera.toLowerCase().startsWith(String(p)))) return null
    if (/^(cancelar?|stop|salir|si\b|no\b|dale\b|cola\b)/i.test(primera)) return null
    const lineas = []
    const vistas = new Set()
    for (const l of crudo.split(/\n+/)) {
        const t = limpiarLinea(l)
        if (!t) continue
        const clave = t.toLowerCase().replace(/\s+/g, '_')
        if (vistas.has(clave)) continue
        vistas.add(clave)
        lineas.push(t)
    }
    if (lineas.length < 2 || lineas.length > MAX_TAGS_COLA) return null
    if (lineas.length === 2 && !lineas.some(l => /[ _]/.test(l))) return null
    return lineas
}

// Opciones en línea de "/r34 lista ...": videos|imagenes|mixto [N] y "cada Xm".
// Devuelve formato y pausa, más el texto SIN opciones (para parsear la lista).
const parsearOpcionesLista = (texto) => {
    const t = String(texto || '')
    let tipo = 'imagen', cantidad = CAPS.imagen
    if (/\b(videos?|vid|mp4)\b/i.test(t)) tipo = 'video'
    else if (/\b(mix(to)?|ambos)\b/i.test(t)) tipo = 'mixto'
    if (tipo !== 'mixto') {
        const num = /\b(?:videos?|vid|mp4|imagenes?|img|image)\s+(\d{1,3})\b/i.exec(t)
        if (num) cantidad = Math.min(parseInt(num[1], 10), CAPS[tipo])
    } else cantidad = CAPS.mixto
    const intervaloMs = parseMinutos(t) || PAUSA_DEFECTO_MS
    const textoLimpio = t
        .replace(/\b(videos?|vid|mp4|imagenes?|img|image|mix(to)?|ambos)\b(\s+\d{1,3})?/gi, ' ')
        .replace(/\bcada\s+\d{1,2}\s*(?:m|min|minutos?)\b/gi, ' ')
        .replace(/[ \t]+\n/g, '\n')
        .trim()
    return { tipo, cantidad, intervaloMs, texto: textoLimpio }
}

// /r34 lista — WIZARD (pedido del dueño, v3): por cada línea SIEMPRE se muestra
// la lista de tags encontrados → eliges el tag → eliges qué enviar → sigue con
// la siguiente línea. Al llegar a la ÚLTIMA se elige el grupo destino y arranca
// la cola. Pausa configurable solo al pegar la lista ("cada Xm").
const CANDIDATOS_MENU = 6

const textoMenuLinea = (idx, total, linea, candidatos, nota = '') => {
    let t = nota || `ꕤ *Lista r34* — personaje *${idx}/${total}*: _${linea}_\n\n`
    if (candidatos.length) {
        t += `Tags encontrados en *Rule34*:\n`
        candidatos.forEach((c, i) => {
            t += `❀ *${i + 1}.* ${c.tag}${c.count ? ` _(${c.count.toLocaleString('es')} sin IA)_` : ''}${c.directo ? ` ✦` : ''}\n`
        })
        t += `\n> ✦ = el nombre tal cual existe\n> Responde el *número* del tag correcto\n> Escribe *otro nombre* y lo busco de nuevo\n> *s* salta este personaje · *cancelar* sale`
    } else {
        t += `No encontré NADA parecido en *Rule34*...\n> Escribe *otro nombre* y lo busco de nuevo\n> *s* salta este personaje · *cancelar* sale`
    }
    return t
}

// Candidatos de UNA línea: SIEMPRE lista (así lo pidió el dueño) — el nombre
// tal cual primero (si tiene posts sin IA) y detrás los parecidos del
// autocomplete. Prohibidos no se buscan ni se sugieren.
const candidatosDeLinea = async (linea, probados = []) => {
    const clave = String(linea || '').trim().toLowerCase().replace(/\s+/g, '_')
    if (esTagProhibido(clave)) return { bloqueado: true, candidatos: [] }
    const out = []
    const vistos = new Set()
    try {
        const directos = await fetchPosts(clave)
        if (directos.length) { out.push({ tag: clave, count: directos.length, directo: true }); vistos.add(clave) }
    } catch { /* sin directo: siguen las sugerencias */ }
    const sugeridas = await suggestTags(clave).catch(() => [])
    for (const s of sugeridas) {
        if (out.length >= CANDIDATOS_MENU) break
        if (vistos.has(s.tag) || probados.includes(s.tag)) continue
        vistos.add(s.tag)
        out.push(s)
    }
    // conteo honesto del menú (negaciones anti-IA/anti-asco, con caché)
    await conConteosHonestos(out)
    return { bloqueado: false, candidatos: out }
}

// Avanza a la siguiente línea pendiente: salta las bloqueadas con aviso, arma
// el menú de la siguiente y, si ya no quedan líneas, cierra el wizard — o la
// lista quedó vacía, o se pasa a elegir el GRUPO destino (y si el bot no está
// en ningún grupo, la cola arranca aquí mismo sin preguntar).
const avanzarWizard = async (conn, m, clave, ses) => {
    while (ses.lineas.length) {
        const linea = ses.lineas.shift()
        const idx = ses.total - ses.lineas.length
        const { bloqueado, candidatos } = await candidatosDeLinea(linea)
        if (bloqueado) {
            await conn.sendMessage(m.chat, { text: `🚫 *${linea}* está bloqueado (menores/asco/prohibido) — lo salto.\n> Este filtro NO se apaga.` }).catch(() => {})
            continue
        }
        setSesion(clave, { ...ses, paso: 'listatag', lineaActual: linea, idx, tags: candidatos, probados: [] })
        await m.react('🔎').catch(() => {})
        await m.reply(textoMenuLinea(idx, ses.total, linea, candidatos))
        return true
    }
    if (!ses.items.length) {
        delSesion(clave)
        await m.react('❌').catch(() => {})
        await m.reply(`ꕤ La lista quedó vacía (todo saltado o bloqueado)...\n> Armamos otra cuando quieras: */r34 lista*`)
        return true
    }
    const grupos = await listaGrupos(conn)
    const listaTxt = ses.items.map(e => `✓ ${e.tag} — *${e.formato.tipo} ${e.formato.cantidad}*`).join('\n')
    if (!grupos.length) {
        delSesion(clave)
        await m.reply(`ꕤ *Lista armada* — *${ses.items.length}* personaje(s):\n${listaTxt}\n\n> No estoy en ningún grupo, así que sale TODO aquí mismo.`)
        return await arrancarCola(conn, m.chat, { dueno: ses.dueno, etiquetas: ses.items, intervaloMs: ses.intervaloMs }, [m.chat])
    }
    setSesion(clave, { paso: 'grupo', dueno: ses.dueno, paraCola: true, etiquetas: ses.items, intervaloMs: ses.intervaloMs, grupos })
    await m.react('🎯').catch(() => {})
    await m.reply(`ꕤ *Lista armada* — *${ses.items.length}* personaje(s):\n${listaTxt}\n\n¿Y a qué grupo los envío?\n\n${textoGrupos(grupos)}`)
    return true
}

const iniciarWizard = async (conn, m, lineas, opts = {}) => {
    await m.react('📋').catch(() => {})
    await m.reply(`ꕤ *Modo lista* — *${lineas.length}* personaje(s).\n> Por cada uno te muestro los tags que encontré y eliges qué mandar.\n> El grupo destino se elige *al final*.`)
    const ses = {
        paso: 'listatag',
        dueno: m.sender,
        lineas: [...lineas],
        total: lineas.length,
        items: [],
        intervaloMs: opts.intervaloMs || PAUSA_DEFECTO_MS,
    }
    setSesion(m.chat, ses)
    return await avanzarWizard(conn, m, m.chat, ses)
}

// Arranca la cola: un tag a la vez, pausa entre tags, persistida a disco.
// Cada item lleva SU formato (lo elegido línea por línea en el wizard);
// cola.formato queda como respaldo para colas viejas guardadas a disco.
const arrancarCola = async (conn, chat, ses, destinos) => {
    const previa = COLAS.get(chat)
    if (previa) { try { clearTimeout(previa.timer) } catch {} }
    const cola = {
        chat,
        dueno: ses.dueno || chat,
        destinos: (destinos?.length ? destinos : [chat]).filter(Boolean),
        etiquetas: ses.etiquetas.filter(e => e.tag).map(e => ({
            tag: e.tag,
            formato: e.formato ? { tipo: e.formato.tipo, cantidad: e.formato.cantidad } : null,
            enviados: 0
        })),
        idx: 0,
        formato: ses.formato || { tipo: 'imagen', cantidad: CAPS.imagen },
        intervaloMs: Math.max(ses.intervaloMs || PAUSA_DEFECTO_MS, PAUSA_MIN_MS),
        activa: true,
        timer: null,
    }
    COLAS.set(chat, cola)
    guardarColas()
    const enGrupo = cola.destinos.filter(d => d !== chat)
    const destinoTxt = enGrupo.length ? `${enGrupo.length} grupo(s)` : 'este chat'
    const formatos = cola.etiquetas.map(e => e.formato).filter(Boolean)
    const unicos = [...new Set(formatos.map(f => `${f.tipo} ${f.cantidad}`))]
    const formatoTxt = formatos.length
        ? (unicos.length === 1 ? `*${unicos[0]}*` : `por personaje — ${unicos.slice(0, 4).join(' · ')}${unicos.length > 4 ? '…' : ''}`)
        : `*${cola.formato.tipo}* (hasta *${cola.formato.cantidad}*)`
    await conn.sendMessage(chat, { text: `✅ *Cola iniciada:* ${cola.etiquetas.length} tag(s) → *${destinoTxt}*\n> Formato: ${formatoTxt}\n> Pausa entre tags: *${Math.round(cola.intervaloMs / 60000)} min*\n> El primero sale YA. Detén todo con *cola cancelar*.` })
    cola.timer = setTimeout(() => { procesarCola(conn, chat).catch(() => {}) }, 3000)
    return true
}

// Procesa UN tag de la cola: búsqueda completa → envío a los destinos → pausa.
async function procesarCola(conn, chat) {
    const cola = COLAS.get(chat)
    if (!cola || !cola.activa || !conn) return
    cola.timer = null
    if (cola.idx >= cola.etiquetas.length) return await terminarCola(conn, chat, cola)
    const item = cola.etiquetas[cola.idx]
    const destinoTxt = cola.destinos.map(d => d === chat ? 'este chat' : `grupo ${d.split('@')[0]}`).join(', ')
    try {
        // gate NSFW por destino: un grupo con nsfw off NO recibe nada
        const utiles = cola.destinos.filter(d => esPrivado(d) || global.db?.data?.chats?.[d]?.nsfw)
        if (!utiles.length) {
            cola.activa = false
            guardarColas()
            await conn.sendMessage(chat, { text: `⏸️ *Cola pausada* (${cola.idx}/${cola.etiquetas.length}): el destino tiene el NSFW apagado.\n> Actívalo con *nsfw on* en el grupo y escribe *cola seguir* o *cola continuar*.` })
            return
        }
        // formato POR personaje: lo elegido en el wizard para esta línea
        const fmt = item.formato || cola.formato
        const r = await buscar(fmt.tipo, item.tag, fmt.cantidad)
        if (!r.medias.length) {
            await conn.sendMessage(chat, { text: `✗ *${item.tag}*: sin resultados (${cola.idx + 1}/${cola.etiquetas.length}).` }).catch(() => {})
        } else {
            const cap = `*[${cola.idx + 1}/${cola.etiquetas.length}]* ${item.tag} — ${r.imagenes ? `${r.imagenes} imágenes` : ''}${r.imagenes && r.videos ? ' + ' : ''}${r.videos ? `${r.videos} vídeos` : ''}... *Pervertido.*`
            for (const d of utiles) await enviar(conn, { chat: d }, r.medias, cap, d)
            item.enviados = r.medias.length
            await conn.sendMessage(chat, { text: `✓ *${item.tag}*: *${r.medias.length}* enviado(s) → ${destinoTxt} (${cola.idx + 1}/${cola.etiquetas.length}).` }).catch(() => {})
        }
    } catch (e) {
        console.error('[r34-cola] fallo tag:', item?.tag, e?.message || e)
        await conn.sendMessage(chat, { text: `⚠︎ *${item?.tag}* falló: ${String(e?.message || e).slice(0, 140)}` }).catch(() => {})
    }
    if (!COLAS.has(chat) || !cola.activa) return // cancelada mientras enviaba
    cola.idx++
    guardarColas()
    if (cola.idx >= cola.etiquetas.length) return await terminarCola(conn, chat, cola)
    const proximo = cola.etiquetas[cola.idx]
    const hora = new Date(Date.now() + cola.intervaloMs).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })
    await conn.sendMessage(chat, { text: `> Siguiente: *${proximo.tag}* en *${Math.round(cola.intervaloMs / 60000)} min* (~${hora}).\n> *cola cancelar* detiene todo · *cola estado* ver progreso.` }).catch(() => {})
    cola.timer = setTimeout(() => { procesarCola(conn, chat).catch(() => {}) }, cola.intervaloMs)
}

const terminarCola = async (conn, chat, cola) => {
    const total = cola.etiquetas.reduce((s, e) => s + (e.enviados || 0), 0)
    COLAS.delete(chat)
    guardarColas()
    return conn.sendMessage(chat, { text: `🏁 *Cola terminada.*\n> ${cola.etiquetas.length} tag(s) · *${total}* archivo(s) enviados en total.\n> Nueva lista: pégala aquí mismo cuando quieras.` }).catch(() => {})
}

// La cola vive indexada por el chat donde se creó, pero WhatsApp ALTERNA el JID
// de un chat privado entre @s.whatsapp.net y @lid — con el lookup exacto,
// "cola cancelar/estado/seguir" dejaban de hallar la cola tras un reinicio o un
// cambio de JID y devolvían false en silencio: la cola seguía mandando y era
// imposible de parar (el dueño tuvo que desactivar el bot). Búsqueda en cascada:
// JID exacto → mismo número (dígitos) → el dueño desde otro chat privado.
const colaDe = (m) => {
    const chat = String(m?.chat || '')
    const exacta = COLAS.get(chat)
    if (exacta) return { cola: exacta, clave: chat }
    for (const [k, c] of COLAS) {
        if (chat && mismoUsuario(k, chat)) return { cola: c, clave: k }
        if (esPrivado(chat) && mismoUsuario(c.dueno, m?.sender)) return { cola: c, clave: k }
    }
    return null
}

const cancelarCola = async (conn, m) => {
    const hallada = colaDe(m)
    if (!hallada || !mismoUsuario(hallada.cola.dueno, m?.sender)) return false
    const { cola, clave } = hallada
    try { clearTimeout(cola.timer) } catch {}
    COLAS.delete(clave)
    guardarColas()
    await m.react('✔️').catch(() => {})
    await m.reply(`✅ *Cola cancelada.* Quedaban *${Math.max(0, cola.etiquetas.length - cola.idx)}* tag(s) por procesar.`).catch(() => {})
    return true
}

const estadoCola = async (m) => {
    // SIEMPRE true si respondió: en RUTA 2 (con prefijo) el handler corta ahí —
    // si devolviera undefined, caería al fallback "Sin cola activa" después de
    // haber mostrado el estado (o el doble mensaje).
    const hallada = colaDe(m)
    if (!hallada || !mismoUsuario(hallada.cola.dueno, m?.sender)) {
        await m.reply(`ꕤ No hay ninguna cola activa en este chat.\n> Pega una lista (una línea por tag) para crear una.`)
        return true
    }
    const cola = hallada.cola
    const restantes = cola.etiquetas.slice(cola.idx).map(e => `${e.tag}${e.formato ? ` (${e.formato.tipo} ${e.formato.cantidad})` : ''}`).join(', ') || 'ninguno'
    let t = `ꕤ *Cola ${cola.activa ? 'activa' : 'PAUSADA'}* — *${cola.idx}/${cola.etiquetas.length}* procesados\n`
    t += `> Formato: ${cola.etiquetas.some(e => e.formato) ? '*por personaje*' : `*${cola.formato.tipo}* (hasta *${cola.formato.cantidad}*)`} · pausa *${Math.round(cola.intervaloMs / 60000)} min*\n`
    t += `> Pendientes: ${restantes}\n`
    t += `> *cola cancelar* detiene todo · ${cola.activa ? '*cola pause* la congela en seco · *cola cada Xm* ajusta la pausa.' : 'está PAUSADA — *cola continuar* la sigue.'}`
    await m.reply(t)
    return true
}

const reanudarColaManual = async (conn, m) => {
    const hallada = colaDe(m)
    if (!hallada || !mismoUsuario(hallada.cola.dueno, m?.sender)) return m.reply(`ꕤ No hay cola pausada aquí.\n> *cola estado* para ver cómo está todo.`)
    const cola = hallada.cola
    cola.activa = true
    guardarColas()
    await m.reply(`▶️ *Cola reanudada* — el siguiente tag sale en unos segundos.`)
    setTimeout(() => { procesarCola(conn, hallada.clave).catch(() => {}) }, 4000)
    return true
}

// PAUSA de la cola (pedido del dueño): congela el avance SIN borrar nada.
// El tag en curso termina de enviar lo que ya empezó (no se corta a media
// tanda) y el siguiente NO se programa. Reanuda con "cola continuar".
const pausarCola = async (conn, m) => {
    const hallada = colaDe(m)
    if (!hallada || !mismoUsuario(hallada.cola.dueno, m?.sender)) {
        await m.reply(`ꕤ No hay ninguna cola activa aquí.\n> Pega una lista (una línea por tag) para crear una.`)
        return true
    }
    const cola = hallada.cola
    try { clearTimeout(cola.timer) } catch {}
    cola.timer = null
    cola.activa = false
    guardarColas()
    await m.reply(`⏸️ *Cola pausada* (${cola.idx}/${cola.etiquetas.length} procesados).\n> Si estaba a media tanda, termina de enviar lo que ya empezó.\n> Reanuda con *cola continuar* · *cola estado* para verlo.`)
    return true
}

// "cola cada Xm": ajusta la pausa de una cola EN CURSO sin cancelar ni volver
// a pegar la lista. CLAMP anti-ban: mínimo 10m, máximo 60m.
const cambiarPausa = async (conn, m, minutos) => {
    const hallada = colaDe(m)
    if (!hallada || !mismoUsuario(hallada.cola.dueno, m?.sender)) {
        await m.reply(`ꕤ No hay ninguna cola activa aquí para cambiarle la pausa.`)
        return true
    }
    const cola = hallada.cola
    cola.intervaloMs = Math.min(Math.max(minutos * 60 * 1000, PAUSA_MIN_MS), PAUSA_MAX_MS)
    guardarColas()
    await m.reply(`⏱️ Pausa de la cola ajustada a *${Math.round(cola.intervaloMs / 60000)} min* entre tags.\n> El cambio aplica al programar el siguiente tag.`)
    return true
}

// Reanudación tras reinicio: los timers mueren con el proceso, así que la cola
// se re-programa en cuanto el socket esté disponible (el before de _r34flow.js
// registra global.__r34conector con cada mensaje).
const reanudarColasPendientes = () => {
    const intenta = (veces) => {
        const conn = global.__r34conector
        if (!conn) { if (veces < 60) setTimeout(() => intenta(veces + 1), 5000); return }
        for (const [chat, cola] of COLAS) {
            if (!cola.activa || cola.timer) continue
            cola.timer = setTimeout(() => { procesarCola(conn, chat).catch(() => {}) }, 10000)
        }
    }
    setTimeout(() => intenta(0), 10000)
}
cargarColas()
reanudarColasPendientes()


// ── textos ──
// El conteo que se muestra es el HONESTO (contarPosts: negaciones anti-IA y
// anti-asco en el servidor) — el count del fetch era el tope de páginas y el
// del autocomplete incluía la IA: por eso el dueño veía 10.007 en el menú,
// 300 al buscar y otro número en la web. resumenHonesto trae el número real.
const resumenTag = (tag, count) =>
    `ꕤ Busqué *${tag}* en Rule34...\n» Encontré *${Number(count || 0).toLocaleString('es')} posts* sin IA.`

const resumenHonesto = async (tag, fallback = 0) => {
    const total = await contarPosts(tag).catch(() => 0)
    return resumenTag(tag, total || fallback)
}

const textoFormato = (tag) =>
    `ꕤ ¿Qué quieres ver de *${tag}*?\n\n❀ *1* o *videos* — hasta *50*\n❀ *2* o *imagenes* — hasta *50*\n❀ *3* o *mixto* — hasta *25* de cada una\n\n> Con cantidad: *videos 20*, *imagenes 35*, *mixto 10*\n> Responde aquí mismo, o con */r34 videos 20*\n> (*cancelar* para salir)`

const textoTags = (tag, sugerencias, nota = '') => {
    let menu = nota || `ꕤ No hay resultados para *${tag}*.\n\nPero encontré estos tags en *Rule34*:\n\n`
    sugerencias.forEach((s, i) => {
        menu += `❀ *${i + 1}.* ${s.tag}${s.count ? ` _(${s.count.toLocaleString('es')} sin IA)_` : ''}${s.directo ? ` ✦` : ''}\n`
    })
    if (sugerencias.some(s => s.directo)) menu += `\n> ✦ = el nombre tal cual existe\n`
    menu += `\n> Responde con el *número* aquí mismo, o con */r34 <número>*\n> (*cancelar* para salir)`
    return menu
}

// Caption del resultado con las partes que de verdad salieron
const textoResultado = (r, tag, aviso = '') => {
    const partes = []
    if (r.videos) partes.push(`*${r.videos} vídeo(s)*`)
    if (r.imagenes) partes.push(`*${r.imagenes} imágenes*`)
    return `Encontré ${partes.join(' y ') || '*0 archivos*'} de *${tag}*... *Pervertido.*${aviso}`
}

// ─────────────────────────────────────────────────────────────
//  MOTOR DE PASOS — compartido por las dos rutas de respuesta.
//  Devuelve true si CONSUMIÓ el mensaje (era respuesta del flujo activo).
//  Nunca lanza: todo el cuerpo va en try/catch.
// ─────────────────────────────────────────────────────────────
const manejarRespuesta = async (conn, m, texto) => {
    // comandos de la cola: funcionan con o sin sesión activa
    const bajo0 = String(texto || '').trim().toLowerCase()
    if (/^cola\s+(cancelar?|stop|parar)$/.test(bajo0) || /^(cancelar?|stop|parar)\s+cola$/.test(bajo0)) return cancelarCola(conn, m)
    if (/^cola\s+(pausar?|pause|detener)$/.test(bajo0)) return pausarCola(conn, m)
    if (/^cola\s+estado$/.test(bajo0)) return estadoCola(m)
    if (/^cola\s+(seguir|reanudar|go|continuar|resume)$/.test(bajo0)) return reanudarColaManual(conn, m)
    // "cola cada Xm": sube o baja la pausa de una cola EN CURSO (valla anti-ban 10-60m)
    const cadaR = /^cola\s+cada\s+(\d{1,2})\s*(?:m|min|minutos?)?$/.exec(bajo0)
    if (cadaR) return cambiarPausa(conn, m, parseInt(cadaR[1], 10))

    const flex = getSesionFlexible(m)
    if (!flex) {
        // MODO LISTA (solo privado): varias líneas cortas = tags a procesar en
        // cola. Sin sesión activa no se consume nada del resto de plugins.
        if (esPrivado(m?.chat) && texto) {
            const lineas = parsearLista(texto)
            if (lineas) {
                try { return await iniciarWizard(conn, m, lineas) } catch (e) {
                    console.error('[r34-cola] lista:', e?.message || e)
                    return false
                }
            }
        }
        return false
    }
    const { ses, clave } = flex
    const bajo = String(texto || '').trim().toLowerCase()

    // mensajes con prefijo = otros comandos → no se consumen aquí (la ruta
    // comando los atiende; /r34 nuevo ya borra la sesión por su cuenta)
    const prefList = Array.isArray(global.prefix) ? global.prefix : [global.prefix || '.']
    const esComando = prefList.some(p => p instanceof RegExp ? p.test(String(texto || '')) : bajo.startsWith(String(p)))
    if (esComando) return false

    try {
        // cancelar en cualquier paso (y de paso, si hay cola activa, también muere)
        if (/^(cancelar?|stop|salir)$/.test(bajo)) {
            const hallada = colaDe(m)
            if (hallada && mismoUsuario(hallada.cola.dueno, m.sender)) {
                try { clearTimeout(hallada.cola.timer) } catch {}
                COLAS.delete(hallada.clave)
                guardarColas()
                await m.reply(`✅ Cola cancelada también: quedaban *${Math.max(0, hallada.cola.etiquetas.length - hallada.cola.idx)}* tag(s).`)
            }
            delSesion(clave)
            await m.reply(`ꕤ Búsqueda cancelada.\n> Vuelve cuando quieras: */r34 <tag>*`)
            return true
        }

        // PASO esperarlista: "/r34 lista" sin contenido → el siguiente mensaje
        // pegado (2+ líneas con pinta de lista) abre el WIZARD. Lo que no sea
        // una lista se ignora EN SILENCIO: en el chat consigo mismo el bot se
        // lee sus propios mensajes y responder a cada uno sería un bucle.
        if (ses.paso === 'esperarlista') {
            const lineas = parsearLista(texto)
            if (lineas) {
                delSesion(clave)
                return await iniciarWizard(conn, m, lineas, ses.opts || {})
            }
            return false
        }

        // PASO listatag (wizard): elegir el tag de los candidatos de la línea
        // actual — número, otro nombre para re-buscar, "s" para saltar.
        if (ses.paso === 'listatag') {
            // pegó OTRA lista → el wizard se reinicia con ella
            const nuevaLista = parsearLista(texto)
            if (nuevaLista) return await iniciarWizard(conn, m, nuevaLista, { intervaloMs: ses.intervaloMs })
            if (/^(s|saltar|siguiente|next)$/.test(bajo)) {
                await m.react('⏭️').catch(() => {})
                return await avanzarWizard(conn, m, clave, ses)
            }
            const n = /^\d{1,2}$/.test(bajo) ? parseInt(bajo, 10) : NaN
            if (!isNaN(n)) {
                if (!ses.tags.length || n < 1 || n > ses.tags.length) {
                    await m.reply(`ꕤ Ese número no está en la lista${ses.tags.length ? ` (van del *1* al *${ses.tags.length}*)` : ' (no hay candidatos)'}...\n> Responde un *número*, escribe *otro nombre*, *s* para saltar o *cancelar*.`)
                    return true
                }
                const cand = ses.tags[n - 1]
                await m.react('⏳').catch(() => {})
                // verificación rápida: el elegido tiene que tener posts sin IA
                const posts = cand.directo ? null : await fetchPosts(cand.tag).catch(() => [])
                const cuenta = cand.directo ? cand.count : (posts?.length || 0)
                if (!cuenta) {
                    const probados = [...new Set([...(ses.probados || []), cand.tag])]
                    const { candidatos: nuevas } = await candidatosDeLinea(ses.lineaActual, probados)
                    const resto = nuevas.filter(c => !probados.includes(c.tag))
                    setSesion(clave, { ...ses, tags: resto, probados })
                    await m.react(resto.length ? '✔️' : '❌').catch(() => {})
                    await m.reply(textoMenuLinea(ses.idx, ses.total, ses.lineaActual, resto, `ꕤ *${cand.tag}* no tiene resultados sin IA (o no existe)${resto.length ? '... ¿No será uno de estos?' : ' y no quedaron parecidos'}...\n\n`))
                    return true
                }
                setSesion(clave, { ...ses, paso: 'listaformato', tagElegido: cand.tag, countElegido: cuenta, probados: [...new Set([...(ses.probados || []), cand.tag])] })
                await m.react('✔️').catch(() => {})
                const cuentaHonestas = await contarPosts(cand.tag).catch(() => 0)
                await m.reply(`ꕤ *${cand.tag}* — *${(cuentaHonestas || cuenta).toLocaleString('es')} posts* sin IA.\n\n¿Qué le mando?\n\n${textoFormato(cand.tag)}`)
                return true
            }
            // re-buscar con OTRO nombre: UNA línea corta con pinta de tag
            const renombrada = texto.includes('\n') ? null : limpiarLinea(texto)
            if (renombrada) {
                const { bloqueado, candidatos } = await candidatosDeLinea(renombrada)
                if (bloqueado) {
                    await m.react('🚫').catch(() => {})
                    await m.reply(`🚫 *${renombrada}* está bloqueado (menores/asco/prohibido) — no lo busco.\n> Escribe *otro nombre*, *s* para saltar o *cancelar*.`)
                    return true
                }
                setSesion(clave, { ...ses, lineaActual: renombrada, tags: candidatos, probados: [] })
                await m.react('🔎').catch(() => {})
                await m.reply(textoMenuLinea(ses.idx, ses.total, renombrada, candidatos))
                return true
            }
            await m.reply(`ꕤ Responde con el *número* del tag, escribe *otro nombre* para re-buscar, *s* para saltar o *cancelar* para salir.`)
            return true
        }

        // PASO listaformato (wizard): qué enviar del tag elegido → guardado con
        // su formato propio y SIGUE la lista (grupo solo al final).
        if (ses.paso === 'listaformato') {
            const nuevaLista = parsearLista(texto)
            if (nuevaLista) return await iniciarWizard(conn, m, nuevaLista, { intervaloMs: ses.intervaloMs })
            if (/^(s|saltar|siguiente|next)$/.test(bajo)) {
                await m.react('⏭️').catch(() => {})
                return await avanzarWizard(conn, m, clave, ses)
            }
            const f = parseFormato(bajo)
            if (!f) {
                await m.reply(textoFormato(ses.tagElegido))
                return true
            }
            const items = [...ses.items, { linea: ses.lineaActual, tag: ses.tagElegido, formato: { tipo: f.tipo, cantidad: f.cantidad } }]
            await m.react('✔️').catch(() => {})
            await m.reply(`✓ *${ses.tagElegido}* — *${f.tipo} ${f.cantidad}* guardado.${f.exceso ? `\n> Pediste de más, te bajé al tope: *${f.cantidad}*.` : ''}`)
            return await avanzarWizard(conn, m, clave, { ...ses, items })
        }

        // PASO tags: elegir de la lista de parecidos
        if (ses.paso === 'tags') {
            const n = /^\d{1,2}$/.test(bajo) ? parseInt(bajo, 10) : NaN
            if (isNaN(n) || n < 1 || n > ses.tags.length) {
                await m.reply(`ꕤ Responde con un *número* del *1* al *${ses.tags.length}* (aquí mismo o */r34 <número>*).\n> (*cancelar* para salir)`)
                return true
            }
            const elegido = ses.tags[n - 1].tag
            // anti-trabado: los tags ya probados no vuelven a aparecer
            const probados = [...new Set([...(ses.probados || []), ses.tag, elegido])]
            await m.react('⏳')
            // conteo PROFUNDO del tag elegido (3 páginas): el primer bloque de
            // 600 de un tag grande trae pocos posts sin IA (99 de mavuika)
            const posts = await fetchPosts(elegido, { paginas: 3, objetivo: 300 })
            if (!posts.length) {
                const nuevas = (await suggestTags(elegido)).filter(s => !probados.includes(s.tag))
                if (!nuevas.length) {
                    delSesion(clave)
                    await m.react('❌')
                    await m.reply(`ꕤ *${elegido}* no tiene nada sin IA en Rule34 (o no existe)...\n> Prueba con otro: */r34 <tag>*`)
                    return true
                }
                setSesion(clave, { ...ses, tag: elegido, tags: nuevas, probados })
                await m.react('✔️')
                await m.reply(textoTags(elegido, nuevas, `ꕤ *${elegido}* no tiene resultados sin IA... ¿No será uno de estos?\n\n`))
                return true
            }
            // formato YA pedido (/r34 tag imagen|video|mix [N]): al elegir el tag
            // se manda DIRECTO con ese formato, sin volver a preguntar. Si el tag
            // elegido no tiene nada de ese tipo, cae al menú de formato en vez de
            // matar la búsqueda (el tag ya lo eligió el dueño).
            if (ses.formatoDirecto) {
                const f = ses.formatoDirecto
                const r = await buscar(f.tipo, elegido, f.cantidad)
                if (!r.medias.length) {
                    setSesion(clave, { ...ses, paso: 'formato', tag: elegido, count: posts.length, probados })
                    await m.react('✔️')
                    await m.reply(`ꕤ *${elegido}* no tiene *${f.tipo}* en la primera tanda... elige otro formato:\n\n${textoFormato(elegido)}`)
                    return true
                }
                delSesion(clave)
                await m.react('✔️')
                const cap = textoResultado(r, elegido)
                if (esPrivado(m.chat)) {
                    await pedirGrupo(conn, m, r.medias, cap)
                    return true
                }
                await enviar(conn, m, r.medias, cap)
                return true
            }
            setSesion(clave, { ...ses, paso: 'formato', tag: elegido, count: posts.length, probados })
            await m.react('✔️')
            await m.reply(`${await resumenHonesto(elegido, posts.length)}\n\n${textoFormato(elegido)}`)
            return true
        }

        // PASO formato: 1/2/3 o videos/imagenes/mixto (+ cantidad)
        if (ses.paso === 'formato') {
            const f = parseFormato(bajo)
            if (!f) {
                await m.reply(textoFormato(ses.tag))
                return true
            }
            await m.react('⏳')
            const r = await buscar(f.tipo, ses.tag, f.cantidad)
            if (!r.medias.length) {
                delSesion(clave)
                await m.react('❌')
                await m.reply(`ꕤ No conseguí *${f.tipo}* para *${ses.tag}*... prueba otro formato o tag.`)
                return true
            }
            delSesion(clave)
            await m.react('✔️')
            const aviso = f.exceso ? `\n\n> Pediste de más, te bajé al tope: *${f.cantidad}*.` : ''
            const cap = textoResultado(r, ses.tag, aviso)
            // privado: el proceso corrió completo → elegir grupo destino
            if (esPrivado(m.chat)) {
                await pedirGrupo(conn, m, r.medias, cap)
                return true
            }
            await enviar(conn, m, r.medias, cap)
            return true
        }

        // PASO grupo (solo privado): 0 = aquí, "1", "1,3", "1 3"...
        if (ses.paso === 'grupo') {
            if (!/^\d[\d\s,]*$/.test(bajo)) {
                await m.reply(`ꕤ Responde con el *número* del grupo (o *0* para este chat), aquí mismo o */r34 <número>*\n\n${textoGrupos(ses.grupos)}`)
                return true
            }
            const nums = [...new Set(bajo.match(/\d+/g).map(Number))]
            const max = ses.grupos.length
            if (nums.some(n => n > max)) {
                await m.reply(`ꕤ Solo hay *${max}* grupo(s) en mi lista...\n> Responde del *0* al *${max}*\n\n${textoGrupos(ses.grupos)}`)
                return true
            }
            const aqui = nums.includes(0)
            const elegidos = nums.filter(n => n >= 1).map(n => ses.grupos[n - 1])
            // cola: los destinos se fijan UNA vez y valen para TODOS los tags
            if (ses.paraCola) {
                const destinos = []
                if (aqui) destinos.push(m.chat)
                for (const g of elegidos) destinos.push(g.id)
                delSesion(clave)
                await m.react('⏳')
                return await arrancarCola(conn, m.chat, ses, destinos)
            }
            delSesion(clave)
            await m.react('⏳')
            const ok = []
            const fallo = []
            for (const g of elegidos) {
                try { await enviar(conn, m, ses.medias, ses.caption, g.id); ok.push(g.nombre) } catch { fallo.push(g.nombre) }
            }
            if (aqui) {
                try { await enviar(conn, m, ses.medias, ses.caption); ok.push('este chat') } catch { fallo.push('este chat') }
            }
            await m.react(ok.length ? '✔️' : '❌')
            if (ok.length) {
                await m.reply(`ꕤ Enviado a: *${ok.join('*, *')}*${fallo.length ? `\n> Falló con: *${fallo.join('*, *')}*` : ''}`)
            } else {
                await m.reply(`*Ugh, no pude enviar a ningún grupo.* 🛠️\n> Intenta de nuevo: */r34 <tag>*`)
            }
            return true
        }

        return true // sesión activa de un paso desconocido → consumida
    } catch (e) {
        console.error('Error flujo r34:', e)
        delSesion(clave)
        try {
            await m.react('❌')
            await m.reply(`*Ugh, algo salió mal con la búsqueda.* 🛠️`)
        } catch {}
        return true
    }
}

export {
    fetchPosts, suggestTags, resolverTag, esVideo, esImagen, tieneIA, esAsqueroso, esTagProhibido,
    parseFormato, buscar, enviar, contarPosts, conConteosHonestos,
    getSesion, setSesion, delSesion,
    getSesionFlexible, tieneSesionR34, delSesionFlexible,
    listaGrupos, textoGrupos, pedirGrupo,
    resumenTag, resumenHonesto, textoFormato, textoTags, textoResultado, colaDe, setEnvioPausa, cargarColas,
    parsearLista, limpiarLinea, parsearOpcionesLista, iniciarWizard, avanzarWizard, candidatosDeLinea, textoMenuLinea, arrancarCola, procesarCola,
    cancelarCola, estadoCola, COLAS, CAPS, PAGINA, guardarColas,
    manejarRespuesta
}
