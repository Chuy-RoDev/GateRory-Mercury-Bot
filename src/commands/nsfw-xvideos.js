import fetch from 'node-fetch'
import axios from 'axios'
import * as cheerio from 'cheerio' // FIX: cheerio 1.2 ya no tiene export default en ESM (solo { load })

// El lote acumulativo: se responde con números, se acumulan y se envían al
// llegar MAX_VIDEOS, tras IDLE_MS sin elegir o TOTAL_MS desde la búsqueda.
// 2 o más van como álbum nativo (sendSylphy, mismo que /pin).
const MAX_VIDEOS = 5
const IDLE_MS = 20_000
const TOTAL_MS = 180_000
const DL_TIMEOUT = 15_000

// Base del sitio (hook para tests deterministas: en producción es siempre xvideos.com)
const XV_BASE = global.xvideosBaseUrl || 'https://www.xvideos.com'

const fixUrl = (u) => (u && u.startsWith('/') ? XV_BASE + u : u)

const handler = async (m, { text, conn, usedPrefix, command }) => {
if (!db.data.chats[m.chat].nsfw && m.isGroup) {
return m.reply(
`╭─「 🔞 𝗫𝘃𝗶𝗱𝗲𝗼𝘀 」\n` +
`│\n` +
`│ ✦ El contenido *NSFW* está desactivado en este grupo.\n` +
`│ ✦ Un admin lo activa con: *${usedPrefix}nsfw on*\n` +
`╰─────────────────`
)
}
if (!text) {
return m.reply(
`╭─「 🔞 𝗫𝘃𝗶𝗱𝗲𝗼𝘀 」\n` +
`│\n` +
`│ ✦ Uso: *${usedPrefix + command} <nombre o link>*\n` +
`│ ✦ Ejemplo: *${usedPrefix + command} latina*\n` +
`│\n` +
`│ ✦ Acumulas hasta *${MAX_VIDEOS}* respondiendo con números.\n` +
`│ ✦ Se envían *juntos en un álbum*.\n` +
`│\n` +
`│ _Ingresa el nombre o link del video._\n` +
`╰─────────────────`
)
}
conn.xvideos = conn.xvideos || {}
const query = text.trim()
const isUrl = query.startsWith(XV_BASE) || /xvideos\.com/i.test(query)

// [ RUTA 1: URL DIRECTA ]
if (isUrl) {
try {
await m.react('🕒')
const res = await xvideosdl(query)
const dll = fixUrl(res.result?.url)
if (!dll) throw new Error('No se encontró el enlace de descarga del video.')
await conn.sendFile(m.chat, dll, 'xvideos.mp4',
`╭─「 🎬 𝗩𝗶𝗱𝗲𝗼 」\n` +
`│ ✦ *${(res.result?.title || 'video').slice(0, 80)}*\n` +
`│ _Descarga completada._ ✅\n` +
`╰─────────────────`, m)
await m.react('✔️')
} catch (e) {
await m.react('✖️')
await conn.reply(m.chat,
`╭─「 ⚠︎ 𝗘𝗿𝗿𝗼𝗿 」\n` +
`│ _${String(e?.message || e).slice(0, 120)}_\n` +
`╰─────────────────`, m)
}
return
}

// [ RUTA 2: BÚSQUEDA + LOTE ]
const res = await search(query)
await m.react('🕒')
if (!res.length) {
return m.reply(
`╭─「 🔞 𝗫𝘃𝗶𝗱𝗲𝗼𝘀 」\n` +
`│\n` +
`│ ✦ Sin resultados para *${query}*.\n` +
`╰─────────────────`
)
}
const list = res.slice(0, 10).map((v, i) =>
`│ ✦ *${i + 1}.* ${(v.title || 'sin título').slice(0, 60)}\n` +
`│    ⌞ _${v.quality || 'sin datos'}_`
).join('\n')
const caption =
`╭─「 🔞 𝗫𝘃𝗶𝗱𝗲𝗼𝘀 · ${query.slice(0, 25)} 」\n` +
`│\n` +
`${list}\n` +
`│\n` +
`│ ✦ Responde con el *número* para acumular (máx *${MAX_VIDEOS}*).\n` +
`│ ✦ Se envían *juntos en un álbum*.\n` +
`╰─────────────────`

// Si tenía una sesión previa activa, se limpia antes de crear la nueva
const previa = conn.xvideos[m.sender]
if (previa) {
clearTimeout(previa.idleTimer)
clearTimeout(previa.totalTimer)
delete conn.xvideos[m.sender]
}

// FIX: guardar el mensaje COMPLETO (mRef) para quotear — la key sola hace que
// Baileys truene con "Cannot read properties of undefined (reading 'fromMe')".
const info = await conn.sendMessage(m.chat, { text: caption }, { quoted: m })
conn.xvideos[m.sender] = {
result: res.slice(0, 10),
key: info?.key || m.key,
mRef: m,
picks: [],
idleTimer: null,
totalTimer: setTimeout(() => flushBatch(conn, m.sender).catch((e) => console.error('[xvideos] fallo el lote (total):', e.message)), TOTAL_MS),
}
programarIdle(conn, m.sender)
await m.react('✔️')
}

handler.before = async (m, { conn }) => {
conn.xvideos = conn.xvideos || {}
const session = conn.xvideos[m.sender]
if (!session || !m.quoted || m.quoted.id !== session.key.id) return
const n = parseInt(m.text.trim())
if (isNaN(n) || n < 1 || n > session.result.length) {
await m.reply(
`╭─「 🔞 𝗫𝘃𝗶𝗱𝗲𝗼𝘀 」\n` +
`│\n` +
`│ ✦ Responde con un número del *1* al *${session.result.length}*.\n` +
`╰─────────────────`
)
return
}
const pick = session.result[n - 1]
if (session.picks.some(p => p.url === pick.url)) {
await m.react('ℹ️')
await m.reply(
`╭─「 🔞 𝗫𝘃𝗶𝗱𝗲𝗼𝘀 」\n` +
`│\n` +
`│ ✦ Ese ya está en tu lote (*${session.picks.length}/${MAX_VIDEOS}*).\n` +
`╰─────────────────`
)
return
}
session.picks.push(pick)
await m.react('✅')

if (session.picks.length >= MAX_VIDEOS) {
return flushBatch(conn, m.sender)
}
programarIdle(conn, m.sender)
await m.reply(
`╭─「 🔞 𝗫𝘃𝗶𝗱𝗲𝗼𝘀 」\n` +
`│\n` +
`│ ✦ Agregado *${session.picks.length}/${MAX_VIDEOS}*.\n` +
`│ ✦ Sigue respondiendo con números, o espera _${Math.round(IDLE_MS / 1000)}s_ sin elegir.\n` +
`╰─────────────────`
)
}

// [ ENVÍO DEL LOTE ]
// Descarga en paralelo (cada fallo queda en null y se descarta) y envía:
// 1 video → sendFile normal | 2+ → álbum nativo con caption en el primer medio.
async function flushBatch(conn, sender) {
const session = conn.xvideos[sender]
if (!session) return
delete conn.xvideos[sender]
clearTimeout(session.idleTimer)
clearTimeout(session.totalTimer)

const { key, picks } = session
const chat = key.remoteJid
if (!picks.length) return
// quoted valido para todo el lote: mensaje completo (key + message). Si por
// alguna razon no existe o esta incompleto, se envia sin quote en vez de crashear.
const ref = (session.mRef && session.mRef.key && session.mRef.message) ? session.mRef : undefined

await conn.sendMessage(chat, { react: { text: '🕒', key } })

const urls = await Promise.all(picks.map(async (p) => {
try {
const r = await xvideosdl(p.url)
return fixUrl(r?.result?.url)
} catch {
return null
}
}))
const valid = urls.filter(Boolean)

if (!valid.length) {
await conn.reply(chat,
`╭─「 ⚠︎ 𝗘𝗿𝗿𝗼𝗿 」\n` +
`│ _Ninguno de los videos se pudo descargar, intenta de nuevo._\n` +
`╰─────────────────`, ref)
return
}

const faltaron = picks.length !== valid.length ? ` de *${picks.length}*` : ''
const caption =
`╭─「 🎬 𝗩𝗶𝗱𝗲𝗼𝘀 」\n` +
`│ ✦ Videos: *${valid.length}*${faltaron}\n` +
`│ _Descarga completada._ ✅\n` +
`╰─────────────────`

if (valid.length === 1) {
await conn.sendFile(chat, valid[0], 'xvideos.mp4', caption, ref)
} else {
const medias = valid.map(u => ({ type: 'video', data: { url: u } }))
medias[0].caption = caption
await conn.sendSylphy(chat, medias, { quoted: ref })
}
await conn.sendMessage(chat, { react: { text: '✔️', key } })
}

function programarIdle(conn, sender) {
const session = conn.xvideos[sender]
if (!session) return
clearTimeout(session.idleTimer)
session.idleTimer = setTimeout(() => flushBatch(conn, sender).catch((e) => console.error('[xvideos] fallo el lote (idle):', e.message)), IDLE_MS)
}

handler.help = ['xvideos']
handler.tags = ['nsfw']
handler.command = ['xvideos', 'xvsearch', 'xvideosdl', 'xvid']
handler.group = true

export default handler

async function search(query) {
try {
const url = `${XV_BASE}/?k=${encodeURIComponent(query)}`
const response = await axios.get(url, { signal: AbortSignal.timeout(DL_TIMEOUT) })
const $ = cheerio.load(response.data)
const results = []
$("div.mozaique > div").each((index, element) => {
const title = $(element).find("p.title a").attr("title")
const videoUrl = XV_BASE + $(element).find("p.title a").attr("href")
const quality = $(element).find("span.video-hd-mark").text().trim()
results.push({ title, url: videoUrl, quality })
})
return results
} catch (error) {
return []
}
}

async function xvideosdl(url) {
const res = await fetch(url, { signal: AbortSignal.timeout(DL_TIMEOUT) })
const html = await res.text()
const $ = cheerio.load(html, { xmlMode: false })
const title = $("meta[property='og:title']").attr("content")
const videoUrl = $("#html5video > #html5video_base > div > a").attr("href")
return { status: 200, result: { title, url: videoUrl } }
}
