import axios from 'axios'

// FIX (#7): el scraper anterior scraping savetwitter.net con axios/cheerio que
// NUNCA se importaban (TypeError en el primer /twitter). Ahora se usa la API
// pública y sin clave de FxTwitter (api.fxtwitter.com — esquema OpenAPI
// verificado en vivo 2026-12-19: media.photos[].url / media.videos[].url +
// duration) con fallback a vxtwitter. Ambas responden 200 en vivo; ya no se
// depende del HTML de un scraper que cambia cada semana.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const TIMEOUT = 30000

let handler = async (m, { conn, args, text, usedPrefix }) => {
  if (!text) {
    return conn.reply(m.chat, `❀ Te faltó el link de una imagen/video de twitter.`, m)
  }
  try {
    await m.react('🕒')
    const result = await twitterScraper(text)
    const d = result.data
    if (d.type === 'video') {
      const caption = `❀ Twitter - Download ❀\n\n> ✦ Autor » ${d.title}\n> ⴵ Duración » ${d.duration}\n> 🜸 URL » ${text}`
      await conn.sendFile(m.chat, d.dl[0].url, 'video.mp4', caption, m)
    } else if (d.images.length > 1) {
      // Varias fotos: álbum con sendSylphy (mismo helper que usa /ppccpp)
      const caption = `❀ Twitter - Download ❀\n\n> 🖼 ${d.images.length} imágenes\n> 🜸 URL » ${text}`
      const medias = d.images.slice(0, 10).map(u => ({ type: 'image', data: { url: u } }))
      await conn.sendSylphy(m.chat, medias, { caption, quoted: m })
    } else {
      await conn.sendMessage(m.chat, {
        image: { url: d.images[0] },
        caption: `❀ Twitter - Download ❀\n\n> ✦ Autor » ${d.title}\n> 🜸 URL » ${text}` }, { quoted: m })
    }
    await m.react('✔️')
  } catch (e) {
    await m.react('✖️')
    return conn.reply(m.chat, `⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${e.message}`, m)
  }
}

handler.command = ["x", "twitter", "xdl"]
handler.help = ["twitter"]
handler.tags = ["descargas"]
handler.group = true

export default handler

async function twitterScraper(url) {
  const idMatch = String(url).match(/(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com)\/(?:#!\/)?[\w-]+\/status(?:es)?\/(\d+)/i)
  if (!idMatch) throw new Error('Link de Twitter/X no válido. Pega la URL completa del tuit.')
  const id = idMatch[1]
  let lastErr = null
  let sinMedia = null
  for (const fuente of [fuenteFx, fuenteVx]) {
    try {
      const r = await fuente(id)
      if (r?.status) return r
      sinMedia = r
    } catch (e) { lastErr = e }
  }
  if (sinMedia && sinMedia.noMedia) throw new Error('Ese tuit no contiene imágenes ni videos descargables.')
  throw lastErr || new Error('No se pudo obtener el contenido de Twitter.')
}

// FxTwitter → { code: 200, tweet: { author: { name }, media: { photos: [{url}],
// videos: [{url, duration, thumbnail_url}] } } }
async function fuenteFx(id) {
  const { data } = await axios.get(`https://api.fxtwitter.com/status/${id}`, { timeout: TIMEOUT, headers: { 'user-agent': UA } })
  if (data?.code !== 200 || !data.tweet) return null
  const t = data.tweet
  const videos = t.media?.videos || []
  const photos = (t.media?.photos || []).map(p => p.url).filter(Boolean)
  if (videos.length) {
    const v = videos[0]
    return {
      status: true,
      data: {
        type: 'video',
        title: t.author?.name || 'Twitter',
        duration: v.duration ? `${Math.round(v.duration)}s` : '-',
        dl: [{ quality: 'MP4', url: v.url }],
        imageUrl: v.thumbnail_url || null
      }
    }
  }
  if (photos.length) return { status: true, data: { type: 'image', title: t.author?.name || 'Twitter', images: photos } }
  return { noMedia: true }
}

// Fallback vxtwitter → { media_extended: [{url, type}], user_name }
async function fuenteVx(id) {
  const { data } = await axios.get(`https://api.vxtwitter.com/status/${id}`, { timeout: TIMEOUT, headers: { 'user-agent': UA } })
  if (!data || !Array.isArray(data.media_extended)) return null
  const videos = data.media_extended.filter(x => x.type === 'video').map(x => x.url).filter(Boolean)
  const photos = data.media_extended.filter(x => x.type === 'image').map(x => x.url).filter(Boolean)
  if (videos.length) {
    return {
      status: true,
      data: { type: 'video', title: data.user_name || 'Twitter', duration: '-', dl: [{ quality: 'MP4', url: videos[0] }], imageUrl: null }
    }
  }
  if (photos.length) return { status: true, data: { type: 'image', title: data.user_name || 'Twitter', images: photos } }
  return { noMedia: true }
}
