import fs from 'fs'
import path from 'path'

let handler = async (m, { usedPrefix, command }) => {
    const quoted = m.quoted ? m.quoted : m
    const mime = (quoted.msg || quoted).mimetype || ''

    if (!/image/.test(mime)) return m.reply(`Cita o envía una imagen junto al comando.\nUso: ${usedPrefix}${command}`)

    const img = await quoted.download()
    // FIX (#43): antes guardaba base64 en chatData.botpfp que NADIE leía (Baileys
    // 7 ya no expone setProfilePicture) — el comando no tenía ningún efecto
    // visible. Su descripción en el menú es "cambiar la imagen del menú por
    // grupo", así que ahora ES eso: mismo esquema de archivo que /setbotbanner.
    const nombre = `menuimg-${m.chat.replace(/[^0-9]/g, '')}.jpg`
    fs.mkdirSync('./src/assets', { recursive: true })
    fs.writeFileSync(path.join('./src/assets', nombre), img)
    const chatData = global.db.data.chats[m.chat]
    chatData.menuImageFile = nombre
    delete chatData.menuImage // esquema viejo
    delete chatData.botpfp // dato muerto de la versión anterior
    await global.db.write()

    await m.react('✔️')
    m.reply(`*Imagen del menú actualizada.*\n\n> Solo aplica en este grupo.`)
}

handler.help = ['setbotpfp']
handler.tags = ['owner']
handler.command = ['setbotpfp', 'botpfp', 'setbotfoto']
handler.group = true
handler.rowner = true
export default handler
