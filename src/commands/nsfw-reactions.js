import { readFileSync } from 'fs'
import { join } from 'path'
import { getModo, fraseReaccion } from '../../lib/personalidad.js'
import { objetivoDe } from '../../lib/menciones.js'

const nsfwData = JSON.parse(readFileSync(join(process.cwd(), 'src/json', 'nsfw.json')))

let handler = async (m, { conn, command, usedPrefix, participants }) => {
    const pref = Array.isArray(global.prefix) ? global.prefix[0] : (global.prefix || usedPrefix || '/')

    if (!global.db?.data?.chats?.[m.chat]?.nsfw && m.isGroup) {
        return m.reply(`ꕤ El contenido *NSFW* está desactivado en este grupo.\n» Un administrador puede activarlo con: *${pref}nsfw on*`)
    }

    // FIX (bug del dueño): la mención se leía SIN await — m.mentionedJid es un
    // getter async y devolvía la Promesa → la mención "no existía" y las
    // interacciones salían en modo "solo". Ahora objetivoDe() resuelve:
    // mención real (LID→PN) → citado → @número → @nombre escrito a mano
    // entre los participantes → remitente.
    let senderJid = typeof m.sender === 'string' ? m.sender : String(m.sender || '')
    let userId = await objetivoDe(m, { participantes: participants || [] })
    if (typeof userId !== 'string' || !userId.includes('@')) userId = senderJid

    // Formato de etiqueta directo (@número) para que WhatsApp lo reconozca
    let getTag = (jid) => `@${jid.split('@')[0]}`

    let fromName = getTag(senderJid)
    let whoName = getTag(userId)

    const commandMap = {
        'cum': 'cum', 'leche': 'cum', 'fuck': 'fuck', 'coger': 'fuck',
        'grabboobs': 'grabboobs', 'agarrartetas': 'grabboobs',
        'suckboobs': 'suckboobs', 'chupartetas': 'suckboobs',
        'blowjob': 'blowjob', 'bj': 'blowjob', 'mamada': 'blowjob',
        'fuck2': 'fuck2', 'coger2': 'fuck2', 'yuri': 'yuri',
        'lesbianas': 'yuri', 'tijeras': 'yuri', 'sixnine': 'sixnine',
        '69': 'sixnine', 'sexo': 'sexo', 'sex': 'sexo', 'violar': 'violar',
        'perra': 'violar', 'boobjob': 'boobjob', 'rusa': 'boobjob',
        'spank': 'spank', 'nalgada': 'spank', 'anal': 'anal',
        'culiar': 'anal', 'lickpussy': 'lickpussy', 'coño': 'lickpussy',
        'fap': 'fap', 'paja': 'fap', 'follar': 'follar',
        'footjob': 'footjob', 'pies': 'footjob', 'grop': 'grop',
        'grope': 'grop', 'manosear': 'grop',
        // FIX (Megumin): 18 interacciones nuevas tomadas de Megumin-Bot-MD —
        // sus GIFs (cdn.yuki-wabot.my.id) se verificaron con HEAD antes de
        // fusionarse en nsfw.json (180/180 vivas en el merge).
        'undress': 'undress', 'encuerar': 'undress',
        'cummouth': 'cummouth', 'boca': 'cummouth',
        'cumshot': 'cumshot',
        'lickdick': 'lickdick',
        'lickass': 'lickass', 'rimming': 'lickass',
        'handjob': 'handjob', 'pajazo': 'handjob',
        'fingering': 'fingering', 'dedos': 'fingering',
        'creampie': 'creampie',
        'facesitting': 'facesitting',
        'futanari': 'futanari',
        'pegging': 'pegging',
        'bondage': 'bondage',
        'deepthroat': 'deepthroat',
        'thighjob': 'thighjob', 'muslos': 'thighjob',
        'yaoi': 'yaoi',
        'bukkake': 'bukkake',
        'orgy': 'orgy', 'orgia': 'orgy',
        'squirting': 'squirting', 'squirt': 'squirting'
    }

    const messagesMap = {
        'cum': {
            mentioned: `${fromName} *se vino dentro de* ${whoName}.`,
            quoted: `${fromName} *se vino dentro de* ${whoName}.`,
            solo: `${fromName} *se vino solo/a... Omitiremos eso.*`
        },
        'fuck': {
            mentioned: `${fromName} *se lo metió sabrosamente a* ${whoName}.`,
            quoted: `${fromName} *cogió fuertemente a* ${whoName}.`,
            solo: `${fromName} *está cogiendo! >.<*`
        },
        'grabboobs': {
            mentioned: `${fromName} *le está agarrando las tetas a* ${whoName}.`,
            quoted: `${fromName} *está agarrando las tetas de* ${whoName}.`,
            solo: `${fromName} *está agarrando unas ricas tetas >.<*`
        },
        'suckboobs': {
            mentioned: `${fromName} *le chupó las tetas a* ${whoName}.`,
            quoted: `${fromName} *está chupando las tetas de* ${whoName}.`,
            solo: `${fromName} *está chupando tetas! >.<*`
        },
        'blowjob': {
            mentioned: `${fromName} *le dio una mamada a* ${whoName}.`,
            quoted: `${fromName} *le está dando una mamada a* ${whoName}.`,
            solo: `${fromName} *está dando una mamada >.<*`
        },
        'fuck2': {
            mentioned: `${fromName} *se la metió ricamente a* ${whoName}.`,
            quoted: `${fromName} *cogió ricamente a* ${whoName}.`,
            solo: `${fromName} *está cogiendo salvajemente.*`
        },
        'yuri': {
            mentioned: `${fromName} *hizo tijeras con* ${whoName}.`,
            quoted: `${fromName} *está haciendo tijeras con* ${whoName}.`,
            solo: `${fromName} *está haciendo tijeras! >.<*`
        },
        'sixnine': {
            mentioned: `${fromName} *está haciendo un 69 con* ${whoName}.`,
            quoted: `${fromName} *hizo un 69 con* ${whoName}.`,
            solo: `${fromName} *está haciendo un 69! >.<*`
        },
        'sexo': {
            mentioned: `${fromName} *tiene sexo fuertemente con* ${whoName}.`,
            quoted: `${fromName} *tiene sexo con* ${whoName}.`,
            solo: `${fromName} *tiene sexo apasionadamente.*`
        },
        'violar': {
            mentioned: `${fromName} *acabas de violar a* ${whoName}...`,
            quoted: `${fromName} *violaste a* ${whoName}...`,
            solo: `${fromName} *violó a alguien random del grupo.*`
        },
        'boobjob': {
            mentioned: `${fromName} *le hizo una rusa a* ${whoName}.`,
            quoted: `${fromName} *le hizo una rusa a* ${whoName}.`,
            solo: `${fromName} *está haciendo una rusa.*`
        },
        'spank': {
            mentioned: `${fromName} *le dio una nalgada a* ${whoName}.`,
            quoted: `${fromName} *nalgueó a* ${whoName}.`,
            solo: `${fromName} *está repartiendo nalgadas! >.<*`
        },
        'anal': {
            mentioned: `${fromName} *le partió el culo a* ${whoName}.`,
            quoted: `${fromName} *se la metió en el ano a* ${whoName}.`,
            solo: `${fromName} *está haciendo un anal.*`
        },
        'lickpussy': {
            mentioned: `${fromName} *le está lamiendo el coño a* ${whoName}.`,
            quoted: `${fromName} *le chupó el coño a* ${whoName}.`,
            solo: `${fromName} *está lamiendo coños! >.<*`
        },
        'fap': {
            mentioned: `${fromName} *se pajea pensando en* ${whoName}.`,
            quoted: `${fromName} *está pajeando a* ${whoName}.`,
            solo: `${fromName} *se pajea tranquilamente.*`
        },
        'follar': {
            mentioned: `${fromName} *folló fuertemente a* ${whoName}.`,
            quoted: `${fromName} *se la metió durísimo a* ${whoName}.`,
            solo: `${fromName} *está follando ricamente.*`
        },
        'footjob': {
            mentioned: `${fromName} *le hizo una paja con los pies a* ${whoName}.`,
            quoted: `${fromName} *está haciendo una paja con los pies a* ${whoName}.`,
            solo: `${fromName} *está haciendo una paja con los pies!*`
        },
        'grop': {
            mentioned: `${fromName} *está manoseando a* ${whoName}.`,
            quoted: `${fromName} *está manoseando a* ${whoName}.`,
            solo: `${fromName} *está manoseando! >.<*`
        },
        // FIX (Megumin): frases de las 18 interacciones nuevas
        'undress': {
            mentioned: `${fromName} *le está quitando la ropa a* ${whoName}.`,
            quoted: `${fromName} *le está encuerando a* ${whoName}.`,
            solo: `${fromName} *se está quitando la ropa.*`
        },
        'cummouth': {
            mentioned: `${fromName} *le acabó en la boca a* ${whoName}.`,
            quoted: `${fromName} *le dio en la boca a* ${whoName}.`,
            solo: `${fromName} *recibió en la boca... qué desastre.*`
        },
        'cumshot': {
            mentioned: `${fromName} *le dejó el cumshot a* ${whoName}.`,
            quoted: `${fromName} *le hizo un cumshot a* ${whoName}.`,
            solo: `${fromName} *recibió un cumshot de la nada.*`
        },
        'lickdick': {
            mentioned: `${fromName} *le está lamiendo la pinga a* ${whoName}.`,
            quoted: `${fromName} *le está lamiendo la pinga a* ${whoName}.`,
            solo: `${fromName} *está lamiéndosela solo/a.*`
        },
        'lickass': {
            mentioned: `${fromName} *le está lamiendo el trasero a* ${whoName}.`,
            quoted: `${fromName} *le está lamiendo el trasero a* ${whoName}.`,
            solo: `${fromName} *se está lamiendo el trasero por curiosidad.*`
        },
        'handjob': {
            mentioned: `${fromName} *le está haciendo una paja a* ${whoName}.`,
            quoted: `${fromName} *le está dando una rica paja a* ${whoName}.`,
            solo: `${fromName} *se está haciendo una paja.*`
        },
        'fingering': {
            mentioned: `${fromName} *le está metiendo los dedos a* ${whoName}.`,
            quoted: `${fromName} *le está metiendo los dedos a* ${whoName}.`,
            solo: `${fromName} *se está metiendo los dedos.*`
        },
        'creampie': {
            mentioned: `${fromName} *le hizo una creampie a* ${whoName}.`,
            quoted: `${fromName} *dejó bien relleno/a por dentro a* ${whoName}.`,
            solo: `${fromName} *quedó bien relleno/a por dentro.*`
        },
        'facesitting': {
            mentioned: `${fromName} *le está sentando la cara a* ${whoName}.`,
            quoted: `${fromName} *le está sentando la cara a* ${whoName}.`,
            solo: `${fromName} *se sentó en su propia cara... no preguntes cómo.*`
        },
        'futanari': {
            mentioned: `${fromName} *está haciendo cosas especiales con* ${whoName}.`,
            quoted: `${fromName} *está haciendo cosas especiales con* ${whoName}.`,
            solo: `${fromName} *está disfrutando de sus... atributos especiales.*`
        },
        'pegging': {
            mentioned: `${fromName} *le está haciendo pegging a* ${whoName}.`,
            quoted: `${fromName} *le está haciendo pegging a* ${whoName}.`,
            solo: `${fromName} *se está pegueando a sí mismo/a.*`
        },
        'bondage': {
            mentioned: `${fromName} *ató con cuerdas a* ${whoName}.`,
            quoted: `${fromName} *dejó atado/a con cuerdas a* ${whoName}.`,
            solo: `${fromName} *se ató solo/a y ahora no puede salir.*`
        },
        'deepthroat': {
            mentioned: `${fromName} *le está haciendo un deepthroat a* ${whoName}.`,
            quoted: `${fromName} *se tragó algo muy hondo de* ${whoName}.`,
            solo: `${fromName} *se tragó algo muy hondo.*`
        },
        'thighjob': {
            mentioned: `${fromName} *le está haciendo una paja entre los muslos a* ${whoName}.`,
            quoted: `${fromName} *se está frotando entre los muslos de* ${whoName}.`,
            solo: `${fromName} *se está frotando entre los muslos.*`
        },
        'yaoi': {
            mentioned: `${fromName} *está teniendo un momento yaoi con* ${whoName}.`,
            quoted: `${fromName} *está teniendo un momento yaoi con* ${whoName}.`,
            solo: `${fromName} *está disfrutando de un momento yaoi solo.*`
        },
        'bukkake': {
            mentioned: `${fromName} *le hizo un bukkake a* ${whoName}.`,
            quoted: `${fromName} *le hizo un bukkake a* ${whoName}.`,
            solo: `${fromName} *recibió un bukkake de quién sabe quién.*`
        },
        'orgy': {
            mentioned: `${fromName} *está en una orgía con* ${whoName}.`,
            quoted: `${fromName} *entró en una orgía con* ${whoName}.`,
            solo: `${fromName} *se metió solo/a a una orgía... raro pero válido.*`
        },
        'squirting': {
            mentioned: `${fromName} *hizo squirt gracias a* ${whoName}.`,
            quoted: `${fromName} *hizo squirt con* ${whoName}.`,
            solo: `${fromName} *squirteó sin control.*`
        }
    }

    const baseCommand = commandMap[command.toLowerCase()]
    
    if (!baseCommand || !nsfwData[baseCommand]) {
        return m.reply(`ꕤ Comando no reconocido.\n» Usa *${pref}help nsfw* para ver la lista.`)
    }

    const commandData = nsfwData[baseCommand]
    const videos = commandData.videos
    const reactEmoji = commandData.reactEmoji
    const messages = messagesMap[baseCommand]

    // Evaluación lógica del mensaje
    let str = (userId === senderJid) 
        ? messages.solo 
        : (m.quoted ? messages.quoted : messages.mentioned)

    // Sabor Rory: una frase suya arriba del caption (solo en modo rory)
    let caption = String(str)
    if (getModo() === 'rory') caption = `${fraseReaccion()}\n\n${caption}`

    if (reactEmoji) await m.react(reactEmoji)
    
    if (m.isGroup) {
        try {
            const video = videos[Math.floor(Math.random() * videos.length)]
            // Menciones activas para ambos involucrados
            const mentions = [senderJid, userId].filter(j => typeof j === 'string' && j.includes('@'))
            
            await conn.sendMessage(m.chat, { 
                video: { url: video }, 
                gifPlayback: true, 
                caption, 
                mentions 
            }, { quoted: m })
            
        } catch (e) {
            console.error(e)
            return m.reply(`ꕤ Error al enviar el video.\n» Usa *${pref}report* para informar.\n\n${e.message}`)
        }
    }
}

handler.help = [
    'cum/leche', 'fuck/coger', 'grabboobs/agarrartetas', 'suckboobs/chupartetas',
    'blowjob/bj/mamada', 'fuck2/coger2', 'yuri/lesbianas/tijeras', 'sixnine/69',
    'sexo/sex', 'violar/perra', 'boobjob/rusa', 'spank/nalgada',
    'anal/culiar', 'lickpussy/coño', 'fap/paja', 'follar',
    'footjob/pies', 'grop/grope/manosear',
    'undress/encuerar', 'cummouth/boca', 'cumshot', 'lickdick', 'lickass/rimming',
    'handjob/pajazo', 'fingering/dedos', 'creampie', 'facesitting', 'futanari',
    'pegging', 'bondage', 'deepthroat', 'thighjob/muslos', 'yaoi',
    'bukkake', 'orgy/orgia', 'squirting/squirt'
]

handler.tags = ['nsfw']
handler.command = [
    'cum', 'leche', 'fuck', 'coger', 'grabboobs', 'agarrartetas',
    'suckboobs', 'chupartetas', 'blowjob', 'bj', 'mamada',
    'fuck2', 'coger2', 'yuri', 'lesbianas', 'tijeras',
    'sixnine', '69', 'sexo', 'sex', 'violar', 'perra',
    'boobjob', 'rusa', 'spank', 'nalgada', 'anal', 'culiar',
    'lickpussy', 'coño', 'fap', 'paja', 'follar',
    'footjob', 'pies', 'grop', 'grope', 'manosear',
    // FIX (Megumin): interacciones nuevas
    'undress', 'encuerar', 'cummouth', 'boca', 'cumshot', 'lickdick',
    'lickass', 'rimming', 'handjob', 'pajazo', 'fingering', 'dedos',
    'creampie', 'facesitting', 'futanari', 'pegging', 'bondage',
    'deepthroat', 'thighjob', 'muslos', 'yaoi', 'bukkake',
    'orgy', 'orgia', 'squirting', 'squirt'
]

handler.group = true

export default handler