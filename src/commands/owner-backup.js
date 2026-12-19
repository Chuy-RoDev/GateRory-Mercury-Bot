import fs from 'fs'

const handler = async (m, { conn, text, command, args, usedPrefix, isROwner }) => {
if (!isROwner) return
try {
const user = m.sender
let mentionedJid = await m.mentionedJid
let who = mentionedJid?.[0] || (await m.quoted?.sender) || (text ? text.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : null)
switch (command) {
case 'backup': case 'copia': {
await m.react('🕒')
const date = new Date().toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })
// SEGURIDAD: creds.json ya NO se envía por WhatsApp — contiene la llave de la
// sesión del bot (quien la tenga puede entrar como él). Para migrar sesión se
// copia la carpeta Sessions/ directamente en el servidor, nunca por chat.
// FIX (#8): la ruta era './database.json' (no existe → crash). La real es
// ./src/database/database.json. Aviso de privacidad añadido al caption.
const database = fs.readFileSync('./src/database/database.json')
await conn.reply(m.chat, `*• Fecha:* ${date}\n> El backup incluye *database.json* (usuarios, gacha, economía). El archivo de sesión ya no se envía por seguridad.\n> ⚠️ Contiene datos de terceros (números, nombres, economía): *no lo reenvíes ni lo publiques*.`, m)
await conn.sendMessage(m.sender, { document: database, mimetype: 'application/json', fileName: `database.json` }, { quoted: m })
await m.react('✔️')
break
}
case 'resetuser': case 'resetear': {
if (!who) return conn.sendMessage(m.chat, { text: `ꕤ Formato de usuario no reconocido.` }, { quoted: m })
const userNumber = who.split('@')[0]
const userData = global.db.data.users?.[who]
if (!userData) return conn.sendMessage(m.chat, { text: `✧ El usuario @${userNumber} no se encuentra en mi base de datos.`, mentions: [who] }, { quoted: m })
if (userData.characters) {
for (let id in userData.characters) {
if (userData.characters[id].user === who) {
delete userData.characters[id]
}}}
if (userData.sales) {
for (let id in userData.sales) {
if (userData.sales[id].user === who) {
delete userData.sales[id]
}}}
for (let id in global.db.data.users) {
if (global.db.data.users[id]?.marry === who) {
delete global.db.data.users[id].marry
}}
delete global.db.data.users[who]
conn.sendMessage(m.chat, { text: `ꕤ Éxito. Todos los datos del usuario @${userNumber} fueron eliminados.`, mentions: [who] }, { quoted: m })
break
}
case 'jadibotmd': {
// FIX: este bloque usaba una variable "bot" que no existía en ningún lado
// (ReferenceError SIEMPRE) y con los aliases jadibot/serbot le robaba el
// comando al serbot real (sockets-serbot.js). Ahora el toggle vive bajo
// /jadibotmd y escribe donde sockets-serbot.js:284 lee: settings[botJid].jadibotmd
const value = text ? text.trim().toLowerCase() : ''
const settings = global.db.data.settings[conn.user.jid] || (global.db.data.settings[conn.user.jid] = {})
const isEnable = settings.jadibotmd ?? true
const enable = value === 'enable' || value === 'on'
const disable = value === 'disable' || value === 'off'
if (enable || disable) {
if (isEnable === enable) return m.reply(`ꕤ El modo *jadibotmd* ya estaba ${enable ? 'activado' : 'desactivado'}.`)
settings.jadibotmd = enable
return conn.reply(m.chat, `ꕤ Has *${enable ? 'activado' : 'desactivado'}* el modo *jadibotmd* (permitir que usen /jadibot).`, m)
}
conn.reply(m.chat, `「✦」Puedes activar o desactivar el modo *jadibotmd* utilizando:\n\n● Activar » ${usedPrefix}jadibotmd enable\n● Desactivar » ${usedPrefix}jadibotmd disable\n\nꕤ Estado actual » *${isEnable ? '✓ Activado' : '✗ Desactivado'}*`, m)
break
}}} catch (e) {
await m.react('✖️')
conn.reply(m.chat, `⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${e.message}`, m)
}}

handler.help = ['backup', 'copia', 'resetuser', 'resetear', 'jadibotmd']
handler.tags = ['owner']
handler.command = ['backup', 'copia', 'resetuser', 'resetear', 'jadibotmd']

export default handler
