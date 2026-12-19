import fs from 'fs'
import path from 'path'

let handler = async (m, { usedPrefix, command }) => {
    const quoted = m.quoted ? m.quoted : m
    const mime = (quoted.msg || quoted).mimetype || ''

    if (!/image/.test(mime)) return m.reply(`Cita o envía una imagen junto al comando.\nUso: ${usedPrefix}${command}`)

    const img = await quoted.download()
    // FIX (#43): la imagen vivía como BASE64 dentro de database.json (un banner
    // inflaba la DB y la ralentizaba en cada arranque y guardado). Ahora se
    // guarda como archivo en src/assets/ y en la DB solo queda el nombre.
    const nombre = `menuimg-${m.chat.replace(/[^0-9]/g, '')}.jpg`
    fs.mkdirSync('./src/assets', { recursive: true })
    fs.writeFileSync(path.join('./src/assets', nombre), img)
    const chatData = global.db.data.chats[m.chat]
    chatData.menuImageFile = nombre
    delete chatData.menuImage // adelgaza la DB de esquema viejo
    await global.db.write()

    await m.react('✔️')
    m.reply(`*Imagen del menú actualizada.*\n\n> Solo aplica en este grupo.`)
}

handler.help = ['setbanner']
handler.tags = ['owner']
handler.command = ['setbotbanner', 'setmenuimg', 'bannermenu']
handler.group = true
handler.rowner = true
export default handler
