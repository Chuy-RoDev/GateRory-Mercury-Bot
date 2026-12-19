import { join } from "path"
import { promises as fs } from "fs"

// FIX (#10): este archivo estaba OFUSCADO (base del repo speed3xz/Arlette-Bot)
// y traía un kill-switch: comparaba el repository.url de ./package.json contra
// SU repo ("solo está disponible para Yuki Suou") → el comando moría SIEMPRE.
// Versión limpia con la misma lógica: busca en src/json/characters.json y borra
// el reclamo de db.data.characters, la lista del usuario, su venta y su favorito.
const charactersFilePath = join(process.cwd(), 'src', 'json', 'characters.json')

async function loadCharacters() {
    const raw = await fs.readFile(charactersFilePath, 'utf-8')
    return JSON.parse(raw)
}

function flattenCharacters(series) {
    return Object.values(series).flatMap(s => Array.isArray(s?.characters) ? s.characters : [])
}

let handler = async (m, { conn, args, usedPrefix, command }) => {
    if (m.isGroup && !global.db.data.chats?.[m.chat]?.gacha) {
        return m.reply(`ꕤ Los comandos de *Gacha* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con el comando:\n» *${usedPrefix}gacha on*`)
    }
    try {
        const user = global.db.data.users[m.sender] || (global.db.data.users[m.sender] = { coin: 0, characters: [] })
        if (!Array.isArray(user.characters)) user.characters = []
        if (!args.length) return m.reply(`ꕤ Debes especificar un personaje para eliminar.\n> Ejemplo » *${usedPrefix + command} Yuki Suou*`)
        const buscado = args.join(' ').trim().toLowerCase()
        const todos = flattenCharacters(await loadCharacters())
        const char = todos.find(c => typeof c?.name === 'string' && c.name.toLowerCase() === buscado)
        if (!char) return m.reply(`ꕤ No se ha encontrado ningún personaje con el nombre *${buscado}*.\n> Puedes sugerirlo usando *${usedPrefix}suggest personaje ${buscado}*`)
        const reclamado = global.db.data.characters?.[char.id]
        if (!reclamado || reclamado.user !== m.sender || !user.characters.includes(char.id)) {
            return m.reply(`ꕤ *${char.name}* no está reclamado por ti.`)
        }
        delete global.db.data.characters[char.id]
        user.characters = user.characters.filter(id => id !== char.id)
        if (user.sales?.[char.id]?.user === m.sender) delete user.sales[char.id]
        if (user.favorite === char.id) delete user.favorite
        await m.reply(`ꕤ *${char.name}* ha sido eliminado de tu lista de reclamados.`)
    } catch (e) {
        await m.reply(`⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${e.message}`)
    }
}

handler.help = ['delchar']
handler.tags = ['gacha']
handler.command = ['delchar', 'deletewaifu', 'delwaifu']
handler.group = true

export default handler
