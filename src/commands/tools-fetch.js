import fetch from 'node-fetch'
import { format } from 'util'

let handler = async (m, { conn, usedPrefix, text }) => {
// FIX: el guard m.fromMe mataba el comando en el chat consigo mismo ("(Tú)" /
// modo self): todos los mensajes del dueño llegan como propios y /fetch quedaba
// mudo — la misma clase de bug que tenía el modo lista de /r34.
if (!/^https?:\/\//.test(text)) return m.reply(`ꕤ Por favor, ingresa la *url* de la pagina.`)
let url = text
let res = await fetch(url)
// FIX: el tope decía 100*1024^3 (100 GiB — inalcanzable, el buffer lo reventaba
// antes). 100 MB real: res.buffer() carga todo a memoria.
if (res.headers.get('content-length') > 100 * 1024 * 1024) {
throw `Content-Length: ${res.headers.get('content-length')}`
}
if (!/text|json/.test(res.headers.get('content-type'))) return conn.sendFile(m.chat, url, 'file', text, m)
let txt = await res.buffer()
try {
txt = format(JSON.parse(txt + ''))
} catch (e) {
txt = txt + ''
} finally {
m.reply(txt.slice(0, 65536) + '')
}}

handler.help = ['get']
handler.tags = ['tools']
handler.command = ['fetch', 'get']

export default handler