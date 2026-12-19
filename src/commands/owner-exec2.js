import cp, { exec as _exec } from 'child_process'
import { promisify } from 'util'

const exec = promisify(_exec).bind(cp)
const handler = async (m, { conn, isOwner, isROwner, command, text, usedPrefix, args }) => {
if (!isROwner) return
// FIX (#18): la comparación era conn.user.jid != conn.user.jid (siempre falsa →
// check muerto). Ahora compara contra el socket principal real.
if (global.conn?.user?.jid !== conn.user?.jid) return m.reply('ꕤ Usa este comando en el número principal del Bot.')
let o
try {
await m.react('🕒')
o = await exec(command.trimStart() + ' ' + text.trimEnd())
await m.react('✔️')
} catch (e) {
o = e
await m.react('✖️')
} finally {
// FIX (#18): si exec lanza un Error plano (sin stdout/stderr), la destructura
// lanzaba TypeError dentro del finally. Con ?. nunca revienta.
const stdout = o?.stdout || ''
const stderr = o?.stderr || ''
if (stdout.trim()) m.reply(stdout)
if (stderr.trim()) m.reply(stderr)
}}

handler.help = ['$']
handler.tags = ['owner']
handler.customPrefix = ['$']
handler.command = new RegExp

export default handler