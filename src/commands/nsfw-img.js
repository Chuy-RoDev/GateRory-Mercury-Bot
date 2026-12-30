import fetch from 'node-fetch'
import { esTagProhibido } from '../../lib/r34flow.js'

// ── /img — buscador de imágenes por tag (adaptado de Megumin-Bot-MD, cmds/nsfw/img.ts) ──
// Fuentes: gelbooru (con la API key del merge de Megumin) → safebooru → danbooru
// (danbooru suele bloquear datacenters con HTML: se detecta y se salta solo).
//   /img <tags>          → fuente principal con respaldo (respeta el NSFW del grupo)
//   /gelbooru|/gbooru    → directo a gelbooru
//   /safebooru|/sbooru   → SOLO contenido seguro (safebooru + rating:general)
//   /danbooru|/dbooru    → directo a danbooru
// En grupos con NSFW apagado, /img solo trae contenido seguro (rating:general).
// Tags de menores/ascos/prohibidos: mismo bloqueo duro que el /r34.
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36' }
const GELBOORU_KEY = 'f965be362e70972902e69652a472b8b2df2c5d876cee2dc9aebc7d5935d128db98e9f30ea4f1a7d497e762f8a82f132da65bc4e56b6add0f6283eb9b16974a1a'
const GELBOORU_USER = '1862243'

const tagLimpio = (q) => String(q || '').trim().toLowerCase().replace(/\s+/g, '_')

async function buscarGelbooru(tag, { soloSeguro = false } = {}) {
    const tags = soloSeguro ? `${tag} rating:general` : tag
    const url = `https://gelbooru.com/index.php?page=dapi&s=post&q=index&json=1&tags=${encodeURIComponent(tags)}&limit=20&api_key=${GELBOORU_KEY}&user_id=${GELBOORU_USER}`
    const res = await fetch(url, { headers: { ...UA, Referer: 'https://gelbooru.com/' }, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`gelbooru HTTP ${res.status}`)
    const json = await res.json()
    return (json?.post || []).filter(p => typeof p.file_url === 'string' && /^https?:/.test(p.file_url))
        .map(p => ({ url: p.file_url, fuente: 'Gelbooru' }))
}

async function buscarSafebooru(tag) {
    const url = `https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&tags=${encodeURIComponent(tag)}&limit=20`
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`safebooru HTTP ${res.status}`)
    const json = await res.json()
    const lista = Array.isArray(json) ? json : (json?.post || [])
    return lista.filter(p => typeof p.file_url === 'string')
        .map(p => ({ url: String(p.file_url).startsWith('http') ? p.file_url : `https://safebooru.org/${p.file_url}`, fuente: 'Safebooru' }))
}

async function buscarDanbooru(tag) {
    const url = `https://danbooru.donmai.us/posts.json?tags=${encodeURIComponent(tag)}&limit=20`
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`danbooru HTTP ${res.status}`)
    const texto = await res.text()
    if (texto.trim().startsWith('<')) throw new Error('danbooru bloqueó la petición')
    const json = JSON.parse(texto)
    if (!Array.isArray(json)) throw new Error('danbooru respondió raro')
    return json.filter(p => (typeof p.file_url === 'string' || typeof p.large_file_url === 'string'))
        .map(p => ({ url: p.file_url || p.large_file_url, fuente: 'Danbooru' }))
}

let handler = async (m, { conn, command, args, usedPrefix, text }) => {
    const ctxErr = (global.rcanalx || {})
    const chat = global.db?.data?.chats?.[m.chat]
    const nsfwOn = !m.isGroup || !!chat?.nsfw

    // gelbooru/danbooru explícitos exigen NSFW en grupos; safebooru siempre puede
    if (/^(danbooru|dbooru|gelbooru|gbooru)$/i.test(command) && !nsfwOn) {
        return m.reply(`ꕤ Esa fuente trae contenido fuerte — el *NSFW* está apagado aquí.\n> Un admin lo enciende con *${usedPrefix}nsfw on*, o usa *${usedPrefix}safebooru <tag>* para lo seguro.`)
    }
    const pideSeguro = /^(safebooru|sbooru)$/i.test(command) || !nsfwOn

    const tag = tagLimpio(args.join(' '))
    if (!tag) {
        return m.reply(`ꕤ Escribe un *tag* para buscar imágenes.\n> Ejemplos: *${usedPrefix}img hatsune_miku* · *${usedPrefix}img genshin_impact*\n> Fuentes: */img* (gelbooru→safebooru→danbooru) · */safebooru* · */gelbooru* · */danbooru*\n> Tip: los tags van con _ en vez de espacios.${m.isGroup ? '' : ''}`)
    }

    // bloqueo duro de menores/ascos (mismo motor que /r34)
    if (esTagProhibido(tag)) {
        await m.react('🚫')
        return m.reply(`ꕤ *No.* Ese tag está bloqueado — menores, asco o prohibido no lo toco ni por error.`)
    }

    await m.react('🕒')
    try {
        // cadena de fuentes según el comando y el NSFW del grupo
        let cadena
        if (/^(danbooru|dbooru)$/i.test(command)) cadena = [() => buscarDanbooru(tag)]
        else if (/^(gelbooru|gbooru)$/i.test(command)) cadena = [() => buscarGelbooru(tag)]
        else if (/^(safebooru|sbooru)$/i.test(command)) cadena = [() => buscarSafebooru(tag), () => buscarGelbooru(tag, { soloSeguro: true })]
        else if (pideSeguro) cadena = [() => buscarGelbooru(tag, { soloSeguro: true }), () => buscarSafebooru(tag)]
        else cadena = [() => buscarGelbooru(tag), () => buscarSafebooru(tag), () => buscarDanbooru(tag)]

        let posts = []
        let ultimoError = null
        for (const fuente of cadena) {
            try {
                posts = await fuente()
                if (posts.length) break
            } catch (e) { ultimoError = e?.message || String(e) }
        }

        if (!posts.length) {
            await m.react('🤷')
            return m.reply(`ꕤ Sin resultados para *${tag}*${ultimoError ? `\n> ${String(ultimoError).slice(0, 100)}` : ''}.\n> Prueba con el tag en inglés o más corto (ej: *miku* en vez de *hatsune_miku_2020*).`)
        }

        const elegido = posts[Math.floor(Math.random() * posts.length)]
        const res = await fetch(elegido.url, { headers: UA, signal: AbortSignal.timeout(25_000) })
        if (!res.ok) throw new Error(`descarga HTTP ${res.status}`)
        const buffer = Buffer.from(await res.arrayBuffer())
        if (!buffer?.length) throw new Error('imagen vacía')

        await conn.sendMessage(m.chat, {
            image: buffer,
            caption: `ꕥ *${tag.replace(/_/g, ' ')}* · ${elegido.fuente}`
        }, { quoted: m })
        await m.react('✅')
    } catch (e) {
        console.error('img:', e?.message || e)
        await m.react('❌')
        return m.reply(`ꕤ No pude traer la imagen.\n> ${String(e?.message || e).slice(0, 120)}`)
    }
}

handler.help = ['img <tag>', 'gelbooru <tag>', 'safebooru <tag>', 'danbooru <tag>']
handler.tags = ['nsfw']
handler.command = ['img', 'imagenbooru', 'gelbooru', 'gbooru', 'safebooru', 'sbooru', 'danbooru', 'dbooru']

export default handler
