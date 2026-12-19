import { generateWAMessageFromContent } from '@whiskeysockets/baileys'
import * as fs from 'fs'

var handler = async (m, { conn, text, participants, isOwner, isAdmin }) => {
    // Permitir uso si es Admin O si es Owner/Dev
    if (!isAdmin && !isOwner) return conn.reply(m.chat, 'ꕤ Este comando solo lo pueden usar administradores o el creador del bot.', m)

    if (!m.quoted && !text) return conn.reply(m.chat, 'ꕤ Debes enviar un texto para hacer un tag.', m)
    
    // FIX (#19): m.mentionedJid es un getter ASYNC (lib/simple.js:2717 devuelve
    // Promise). Sin await la detección de menciones moría en silencio.
    let mentionedJid = await m.mentionedJid || []
    let users = participants.map(u => conn.decodeJid(u.id))
    let htextos = text ? text : (m.quoted && m.quoted.text) ? m.quoted.text : "¡¡¡Hola!!!"

    let quotedMentions = m.quoted ? (await m.quoted.mentionedJid || []) : []
    if ((mentionedJid && mentionedJid.length) || quotedMentions.length) {
        let copy = htextos
        let list = mentionedJid.length ? mentionedJid : quotedMentions
        for (let i = 0; i < list.length; i++) {
            let num = list[i].split('@')[0]
            copy = copy.replace(/@\S+/, '@' + num)
        }
        htextos = copy
    }

    try {
        let q = m.quoted ? m.quoted : m
        let c = m.quoted ? await m.getQuotedObj() : m.msg || m.text || m.sender

        if (m.quoted && (!c || !c.message)) throw new Error('quoted corrupto')

        let msg = conn.cMod(
            m.chat,
            generateWAMessageFromContent(m.chat, {
                [m.quoted ? q.mtype : 'extendedTextMessage']: m.quoted ? c.message[q.mtype] : { text: '' || c }
            }, { quoted: null, userJid: conn.user.id }),
            htextos || q.text,
            conn.user.jid,
            { mentions: users }
        )

        const messageId = msg.key?.id || Math.random().toString(36).slice(2, 12).toUpperCase()
        await conn.relayMessage(m.chat, msg.message, { messageId })

    } catch {
        let users = participants.map(u => conn.decodeJid(u.id))
        let quoted = m.quoted ? m.quoted : m
        let mime = (quoted.msg || quoted).mimetype || ''
        let isMedia = /image|video|sticker|audio/.test(mime)
        let more = String.fromCharCode(8206)
        let masss = more.repeat(850)

        if ((isMedia && quoted.mtype === 'imageMessage') && htextos) {
            var mediax = await quoted.download?.()
            conn.sendMessage(m.chat, { image: mediax, caption: htextos, mentions: users }, { quoted: null })
        } else if ((isMedia && quoted.mtype === 'videoMessage') && htextos) {
            var mediax = await quoted.download?.()
            conn.sendMessage(m.chat, { video: mediax, mimetype: 'video/mp4', caption: htextos, mentions: users }, { quoted: null })
        } else if ((isMedia && quoted.mtype === 'audioMessage') && htextos) {
            var mediax = await quoted.download?.()
            conn.sendMessage(m.chat, { audio: mediax, mimetype: 'audio/mp4', fileName: 'Hidetag.mp3', mentions: users }, { quoted: null })
        } else if ((isMedia && quoted.mtype === 'stickerMessage') && htextos) {
            var mediax = await quoted.download?.()
            conn.sendMessage(m.chat, { sticker: mediax, mentions: users }, { quoted: null })
        } else {
            await conn.relayMessage(m.chat, { extendedTextMessage: { text: `${masss}\n${htextos}\n`, contextInfo: { mentionedJid: users } } })
        }
    }
}

handler.help = ['hidetag']
handler.tags = ['grupo']
handler.command = ['hidetag', 'notificar', 'notify', 'tag', 'n']
handler.group = true
export default handler