// ── RESOLUCIÓN DE OBJETIVOS PARA COMANDOS CON MENCIÓN ──
// Fix del bug del dueño: "/pat @Perez" salía "Chuy se acaricia a si mismo".
// Causas reales (reproducidas en test):
//   1. m.mentionedJid es un getter ASYNC (devuelve una PROMESA) — los plugins
//      que lo leían sincrónico (anime-reactions, nsfw-reactions, robwaifu,
//      giveallharem) recibían la Promesa: .length/.forEach/[0] daban
//      undefined → la mención "no existía" → caía al remitente.
//   2. Si el @nombre se escribe a mano (sin entidad de mención en el mensaje),
//      NO hay mentionedJid que valga: hay que buscar el @nombre del texto
//      entre los participantes del grupo.
// Esta librería une todos los caminos en UN solo orden:
//   mención real (async, LID→PN resuelto) → citado → @número en el texto →
//   @nombre del texto buscado entre participantes → el propio remitente.
// Los comandos que ya funcionaban (await m.mentionedJid) siguen igual; los
// rotos migran aquí y los que quieren la búsqueda por @nombre también.

export const digitosJid = (v) => {
    const str = Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '')
    return str.split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
}

const mismoUsuario = (a, b) => {
    const da = digitosJid(a), db = digitosJid(b)
    return !!da && da === db
}

// Todas las menciones del mensaje como ARRAY plano (la promesa del getter se
// espera bien; si el getter truena, cae al contextInfo crudo).
export async function mencionesDe(m) {
    let lista = []
    try {
        const res = await m.mentionedJid
        if (Array.isArray(res)) lista = res.filter(j => typeof j === 'string' && j.includes('@'))
    } catch { }
    if (!lista.length) {
        const crudo = m.msg?.contextInfo?.mentionedJid || m.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
        if (Array.isArray(crudo)) lista = crudo.filter(j => typeof j === 'string' && j.includes('@'))
    }
    return lista
}

// El objetivo de una interacción: ¿a quién le va la acción?
// Devuelve SIEMPRE un jid (fallback: el remitente). Si el resultado es el
// propio remitente, la interacción sale en modo "a sí mismo" — correcto.
export async function objetivoDe(m, { participantes = [] } = {}) {
    const yo = m.sender || ''

    // 1. mención real: la PRIMERA que no sea el propio remitente
    //    (si te mencionas a ti mismo, es modo "a sí mismo" y no pierde el turno)
    const menciones = await mencionesDe(m)
    const ajeno = menciones.find(j => !mismoUsuario(j, yo))
    if (ajeno) return ajeno

    // 2. citado
    let citado = null
    try { citado = await Promise.resolve(m.quoted?.sender).catch(() => null) } catch { }
    if (typeof citado === 'string' && citado.includes('@') && !mismoUsuario(citado, yo)) return citado

    // 3. @número escrito a mano en el texto ("/pat @5215512345678")
    const texto = String(m.text || '')
    const num = texto.match(/@(\d{8,15})\b/)
    if (num && !mismoUsuario(`${num[1]}@s.whatsapp.net`, yo)) return `${num[1]}@s.whatsapp.net`

    // 4. @nombre escrito a mano ("/pat @Perez" sin entidad): se busca entre los
    //    participantes del grupo por nombre exacto (insensible a mayúsculas,
    //    espacios y símbolos). Solo match EXACTO: "Perez" no matchea "Perezoso".
    if (participantes.length) {
        const normalizar = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
        const nombres = [...texto.matchAll(/@([\p{L}\p{N}][\p{L}\p{N}_.-]{1,30})/gu)]
            .map(x => normalizar(x[1])).filter(n => n.length >= 2)
        for (const buscado of nombres) {
            for (const p of participantes) {
                for (const jid of [p.jid, p.pn, p.lid, p.id]) {
                    if (!jid) continue
                    const nombre = nombreDesdeFuentes(jid)
                    if (nombre && normalizar(nombre) === buscado) return jid
                }
            }
        }
    }

    // 5. nada → el remitente ("se acaricia a sí mismo" cuando corresponde)
    return yo
}

// Nombre en la db de usuarios probando TODOS los formatos del jid (pn y lid).
const nombreDesdeFuentes = (jid) => {
    const directo = global.db?.data?.users?.[jid]?.name
    if (typeof directo === 'string' && directo.trim()) return directo.trim()
    // el jid puede estar guardado en su otro formato (pn↔lid)
    const mapeado = global.lidMap?.[jid]
    if (mapeado) {
        const n = global.db?.data?.users?.[mapeado]?.name
        if (typeof n === 'string' && n.trim()) return n.trim()
    }
    for (const [lid, pn] of Object.entries(global.lidMap || {})) {
        if (pn === jid) {
            const n = global.db?.data?.users?.[lid]?.name
            if (typeof n === 'string' && n.trim()) return n.trim()
        }
    }
    return ''
}

// Mejor nombre para mostrar: db (ambos formatos) → chats/pushName → dígitos.
// Reemplaza al getUsername local de cada plugin, que con jid @lid devolvía
// el número LID crudo (por eso salían "acaricia a 987654321098765").
export async function nombreDe(jid, conn) {
    if (!jid || typeof jid !== 'string') return 'usuario'
    const deDb = nombreDesdeFuentes(jid)
    if (deDb) return deDb
    try {
        const n = await conn?.getName?.(jid)
        if (typeof n === 'string' && n.trim()) return n.trim()
    } catch { }
    if (typeof global.getProperName === 'function') {
        try {
            const n = await global.getProperName(conn, jid)
            if (typeof n === 'string' && n.trim()) return n.trim()
        } catch { }
    }
    return jid.split('@')[0]
}
