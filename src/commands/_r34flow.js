// Respuestas sueltas del flujo /r34 (números, "videos", listas pegadas, "cola
// estado"): toda la lógica vive en manejarRespuesta() de lib/r34flow.js.
// Nunca corta el procesamiento de otros plugins.
import { manejarRespuesta } from '../../lib/r34flow.js'

// En modo self el bot se lee a sí mismo: todo lo que él envía queda marcado
// por id y aquí se descarta, para no hacer un bucle infinito.
const marcarConector = (conn) => {
    if (!conn || conn.__r34marcado) return
    conn.__r34marcado = true
    global.__r34enviados ??= new Set()
    const orig = conn.sendMessage.bind(conn)
    conn.sendMessage = async (...a) => {
        const r = await orig(...a)
        try {
            const id = r?.key?.id
            if (id) {
                global.__r34enviados.add(id)
                if (global.__r34enviados.size > 500) global.__r34enviados = new Set([...global.__r34enviados].slice(-300))
            }
        } catch { /* sin id marcable: el guard de textos decorados es el respaldo */ }
        return r
    }
}

export async function before(m, { conn }) {
    if (!m?.text || !m.chat) return
    // mensaje del PROPIO bot → fuera (ver marcarConector)
    if (m.key?.id && global.__r34enviados?.has(m.key.id)) return
    // MODO SELF: en el chat consigo mismo ("(Tú)" en WhatsApp) los mensajes del
    // dueño llegan con fromMe=true y el handler los atiende como owner — aquí
    // se aceptan SOLO en ese chat (el chat del número del bot). En cualquier
    // otra conversa, lo propio se ignora para no reaccionar a lo que el dueño
    // escribe con otras personas.
    const jid = (c) => String(c || '').split(':')[0].split('@')[0]
    const esChatSelf = !!conn?.user && (jid(m.chat) === jid(conn.user.jid) || (!!conn.user.lid && jid(m.chat) === jid(conn.user.lid)))
    if (m.fromMe && !esChatSelf) return
    // el socket vivo se registra para las colas: tras un reinicio, las colas
    // guardadas en tmp/r34_colas.json se re-programan con este conn
    if (conn) {
        global.__r34conector = conn
        marcarConector(conn)
    }
    try {
        await manejarRespuesta(conn, m, m.text)
    } catch { /* nunca rompe el flujo de otros plugins */ }
}
