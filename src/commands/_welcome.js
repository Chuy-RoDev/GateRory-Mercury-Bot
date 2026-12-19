import fs from 'fs'
import { WAMessageStubType } from '@whiskeysockets/baileys'

async function generarBienvenida({ conn, userId, groupMetadata, chat }) {
    const username = `@${userId.split('@')[0]}`
    const desc = groupMetadata?.desc?.toString() || 'Sin descripción'
    const subject = groupMetadata?.subject || 'Grupo'
    const mensaje = (chat.sWelcome || '૮꒰ ˶• ᴗ •˶꒱ა Disfruta tu estadía en el grupo!\n\n> ❍ Personaliza este mensaje usando: *:setwelcome*')
        .replace(/{usuario}/g, `${username}`)
        .replace(/{grupo}/g, `*${subject}*`)
        .replace(/{desc}/g, `${desc}`)
    
    const caption = `\`❏ BIENVENIDO/A\`\n──────────────────\n> ✰ *Grupo:* *${subject}*\n> ꕤ *Usuario:* ${username}\n> ✦ *Info:* Usa \`:help\` para ver los comandos\n\n> ❀ *Mensaje:*\n\n${mensaje}`

    let imageBuffer
    try {
        const profilePic = await conn.profilePictureUrl(userId, 'image').catch(() => null)
        if (profilePic) {
            const response = await fetch(profilePic, { signal: AbortSignal.timeout(30000) })
            imageBuffer = Buffer.from(await response.arrayBuffer())
        } else {
            imageBuffer = global.welcomeConfig?.defaultAvatar
        }
    } catch {
        imageBuffer = global.welcomeConfig?.defaultAvatar
    }

    return { image: imageBuffer, caption, mentions: [userId] }
}

async function generarDespedida({ conn, userId, groupMetadata, chat }) {
    const username = `@${userId.split('@')[0]}`
    const desc = groupMetadata?.desc?.toString() || 'Sin descripción'
    const subject = groupMetadata?.subject || 'Grupo'
    const mensaje = (chat.sBye || '{usuario} salió del grupo 👋')
        .replace(/{usuario}/g, `${username}`)
        .replace(/{grupo}/g, `*${subject}*`)
        .replace(/{desc}/g, `*${desc}*`)
    
    const caption = `\`❏ ADIÓS\`\n──────────────────\n> ✰ *Grupo:* *${subject}*\n> ꕤ *Usuario:* ${username}\n> ✦ *Info:* Esperamos verte pronto\n\n> ❀ *Mensaje:*\n\n${mensaje}`

    let imageBuffer
    try {
        const profilePic = await conn.profilePictureUrl(userId, 'image').catch(() => null)
        if (profilePic) {
            const response = await fetch(profilePic, { signal: AbortSignal.timeout(30000) })
            imageBuffer = Buffer.from(await response.arrayBuffer())
        } else {
            imageBuffer = global.welcomeConfig?.defaultAvatar
        }
    } catch {
        imageBuffer = global.welcomeConfig?.defaultAvatar
    }

    return { image: imageBuffer, caption, mentions: [userId] }
}

let handler = m => m
handler.before = async function (m, { conn, participants, groupMetadata }) {
    if (!m.messageStubType || !m.isGroup) return !0
    
    const chat = global.db.data.chats[m.chat]
    if (!chat) return !0
    
    const primaryBot = chat.primaryBot
    // FIX: comparación por dígitos, igual que _infomessage.js — el JID completo
    // no cuadra (sufijo de dispositivo / conn.user.jid undefined en Baileys 7)
    // y la bienvenida/despedida moría en silencio.
    const digitos = (j) => String(j || '').replace(/\D/g, '')
    if (primaryBot && digitos(conn.user?.id || conn.user?.jid) !== digitos(primaryBot)) return !1
    
    if (!groupMetadata) {
        groupMetadata = await conn.groupMetadata(m.chat).catch(() => null)
    }
    if (!groupMetadata) return !0

    const userId = m.messageStubParameters[0]
    
    if (chat.welcome && m.messageStubType == WAMessageStubType.GROUP_PARTICIPANT_ADD) {
        const { image, caption, mentions } = await generarBienvenida({ conn, userId, groupMetadata, chat })
        // FIX (#31): global.rcanal es UN objeto compartido por todos los mensajes —
        // mutarlo metiendo las menciones cruzaba dos bienvenidas simultáneas (la
        // segunda pisa la primera). Se clona por envío y las menciones van
        // explícitas en el content (antes se perdían si el template estaba vacío).
        const ctx = structuredClone(global.rcanal || {})
        if (ctx.contextInfo) ctx.contextInfo.mentionedJid = mentions
        await conn.sendMessage(m.chat, { image: image, caption, mentions, ...ctx }, { quoted: null })
    }

    if (chat.bye && (m.messageStubType == WAMessageStubType.GROUP_PARTICIPANT_REMOVE || m.messageStubType == WAMessageStubType.GROUP_PARTICIPANT_LEAVE)) {
        const { image, caption, mentions } = await generarDespedida({ conn, userId, groupMetadata, chat })
        const ctx = structuredClone(global.rcanal || {})
        if (ctx.contextInfo) ctx.contextInfo.mentionedJid = mentions
        await conn.sendMessage(m.chat, { image: image, caption, mentions, ...ctx }, { quoted: null })
    }
    return !0
}

export { generarBienvenida, generarDespedida }
export default handler
