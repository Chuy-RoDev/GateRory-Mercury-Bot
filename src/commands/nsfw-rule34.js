// /r34 — REHECHO DESDE 0 (v2). La idea del dueño:
//   · /r34 <tag>            → SIEMPRE se muestra la lista de tags y él elige el
//                             correcto; después pregunta ¿videos, imágenes o mixto?
//   · /r34 <tag> video [N]  → elige el tag y sale VIDEOS (máx 50; aliases r34vid/rule34vid/rulevid)
//   · /r34 <tag> imagen [N] → elige el tag y sale IMÁGENES (máx 50)
//   · /r34 <tag> mix [N]    → elige el tag y sale MIXTO (máx 25 de cada)
//   · ANTI-IA               → nada de resultados hechos/tocados por IA
//   · EN PRIVADO            → el proceso corre completo ANTES de enviar y al
//                             final eliges a qué grupo mandarlo (0 = este chat)
//   · /r34 cola cancelar|estado|seguir → control de la cola también con prefijo
//   · RESPUESTAS con DOS rutas que comparten el motor manejarRespuesta():
//       RUTA 1: número/respuesta suelta (atendida por _r34flow.js, before)
//       RUTA 2: */r34 <respuesta>* — ESTE archivo (pasa por el mismo camino que
//               el comando, funciona aunque el before no se llegue a ejecutar)
import {
    fetchPosts, suggestTags, resolverTag, setSesion, delSesionFlexible,
    getSesionFlexible, manejarRespuesta, esTagProhibido, conConteosHonestos, contarPosts,
    parsearLista, limpiarLinea, parsearOpcionesLista, iniciarWizard,
    resumenHonesto, textoFormato, textoTags, CAPS, PAGINA
} from '../../lib/r34flow.js'

const VIDEO_CMDS = ['r34vid', 'rule34vid', 'rulevid']

const handler = async (m, { conn, args, usedPrefix, command }) => {
    // Gate NSFW en grupos (igual que siempre)
    const chat = global.db?.data?.chats?.[m.chat]
    if (m.isGroup && !chat?.nsfw) {
        return m.reply(`El NSFW está deshabilitado... ¿Realmente quieres hacer esto?..\n> Un administrador debe activarlo con: *${usedPrefix}nsfw on*`)
    }

    const esPrivado = !/@g\.us$/.test(m.chat)
    const argumentos = (args || []).join(' ').trim()

    // ── RUTA 2: /r34 <respuesta del flujo activo> ──
    // solo consume si es claramente una respuesta: números, "cancelar",
    // saltar ("s"/"siguiente", para el wizard de la lista) o palabra de
    // formato cuando el paso activo es justamente de formato
    if (argumentos && /^(cancelar?|s|saltar|siguiente|\d{1,3}(\s*[,.]\s*\d{1,3})*)$/i.test(argumentos)) {
        if (await manejarRespuesta(conn, m, argumentos)) return
        // sin sesión activa y mandó un número → no hay nada que elegir
        return m.reply(`ꕤ No hay nada que elegir...\n> Empieza una búsqueda: *${usedPrefix}r34 <tag>*`)
    }
    if (argumentos && /^(videos?|vid|imagenes?|img|mixto?|mix)(\s+\d{1,3})?$/i.test(argumentos)) {
        const flex = getSesionFlexible(m)
        if (flex?.ses?.paso === 'formato' || flex?.ses?.paso === 'listaformato') {
            if (await manejarRespuesta(conn, m, argumentos)) return
        }
    }
    // comandos de la cola ESCRITOS CON PREFIJO: /r34 cola cancelar|estado|pause|...
    // (sin prefijo ya los atiende el before). Antes caían a la búsqueda normal —
    // "/r34 cola cancelar" acababa buscando tags de "cola_cancelar" — y con el
    // cambio de JID del chat la cola quedaba sin forma de pararse.
    if (argumentos && /^(cola(\s+(cancelar?|stop|parar|estado|seguir|reanudar|go|continuar|resume|pausar?|pause|detener|cada\s+\d{1,2}\s*m?))?|(cancelar?|stop|parar)\s+cola)$/i.test(argumentos)) {
        if (await manejarRespuesta(conn, m, argumentos)) return
        return m.reply(`ꕤ Sin cola activa aquí...\n> Pega una lista (una línea por tag) para crear una.`)
    }

    // ── búsqueda NUEVA: siempre arranca de cero (borra sesiones bajo cualquier
    //    variante de JID del chat: @s.whatsapp.net o @lid) ──
    delSesionFlexible(m)

    // ── /r34 lista — WIZARD (pedido del dueño): lista vertical de personajes →
    //    por cada uno se muestran los tags encontrados (SIEMPRE, exista o no el
    //    nombre), eliges el tag, eliges qué enviar y sigue con la siguiente —
    //    el GRUPO destino se elige al final. Pausa de una: "cada Xm". ──
    if (/^listas?$/.test((args?.[0] || '').toLowerCase())) {
        if (!esPrivado) return m.reply(`ꕤ La lista se maneja en *privado* — ahí no saturamos grupos.\n> Escríbeme al privado: *${usedPrefix}r34 lista*`)
        const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const reLista = new RegExp(`^\\s*${esc(usedPrefix)}\\s*${esc(command)}\\s*listas?\\b`, 'i')
        const { intervaloMs, texto } = parsearOpcionesLista(String(m.text || '').replace(reLista, ''))
        const lineas = texto ? parsearLista(texto) : null
        if (lineas) return await iniciarWizard(conn, m, lineas, { intervaloMs })
        if (!texto) {
            setSesion(m.chat, { paso: 'esperarlista', dueno: m.sender, opts: { intervaloMs } })
            await m.react('📋')
            return m.reply(`ꕤ Manda la lista: *una línea por personaje*\n\nHoshimi Miyabi\nJane Doe\nKomi Shouko\n\n> Por cada uno te muestro los tags que encontré y eliges qué mandar (*videos/imagenes/mixto*).\n> Numeración (1. 2.), viñetas (- •) o emojis también valen — lo suelto se salta solo.\n> El grupo destino se elige AL FINAL (o *0* para este chat).\n> Pausa entre personajes: mínimo *10 min* — súbelo con *${usedPrefix + command} lista cada 15m*\n> Tienes *10 minutos* para pegarla · (*cancelar* para salir)`)
        }
        // pegó texto pero no cuadra como lista: 1 tag → búsqueda normal; más → error claro
        const utiles = texto.split('\n').map(limpiarLinea).filter(Boolean)
        if (utiles.length === 1) {
            args = [utiles[0].replace(/\s+/g, '_')]
        } else {
            await m.react('❌')
            return m.reply(`ꕤ Eso no me sirve como lista...\n> Una línea por personaje (máx *25*) y con nombres de verdad:\nHoshimi Miyabi\nJane Doe`)
        }
    }

    if (!args[0]) {
        return m.reply(`Esto... ¿Realmente quieres que haga esto?... *Pervertido.*\n\n> *Ejemplos:*\n*${usedPrefix + command} mika_misono* → te pregunto: ¿videos, imágenes o mixto?\n*${usedPrefix + command} mika_misono video 50* → directo solo vídeos\n*${usedPrefix + command} mika_misono imagen 20* → directo solo imágenes\n*${usedPrefix + command} mika_misono mix 10* → directo mixto\n*${usedPrefix + command} lista* → pegas una lista y personaje por personaje eliges el tag y qué mandar; el grupo se elige al final\n\n> La cola se controla donde quieras con: *cola pause* (congela), *cola continuar*, *cola estado*, *cola cada 15m* (ajusta la pausa, mínimo 10m) y *cola cancelar*.\n> Tip: los tags van con _ en vez de espacios.`)
    }

    const rawInput = args.join(' ')
    const esVideoCmd = VIDEO_CMDS.includes(command)
    const pideVideo = esVideoCmd || /\b(video|vid|mp4)\b/i.test(rawInput) || /_video/i.test(rawInput)
    const pideImagen = /\b(imagen|img|image)\b/i.test(rawInput)
    const pideMixto = /\b(mix|mixto)\b/i.test(rawInput)
    // nº explícito en los args directos (video 50 / mix 10)
    const numDirecto = /\b(\d{1,3})\b/.exec(rawInput)
    const N = numDirecto ? parseInt(numDirecto[1], 10) : null
    // tag limpio: sin palabras de tipo ni números sueltos
    const cleanTag = rawInput
        .replace(/\b(video|vid|mp4|imagen|img|image|mix|mixto|menu|menú|pasos)\b/gi, ' ')
        .replace(/\b\d{1,3}\b/g, ' ')
        .trim().replace(/\s+/g, '_')
    const soloUnderscores = /^_+$/.test(cleanTag)

    const ceroDe = (tipo) => tipo === 'video' ? 'vídeos' : tipo === 'imagen' ? 'imágenes' : 'archivos'

    try {
        await m.react('⏳')

        if (soloUnderscores || !cleanTag) {
            await m.react('❌')
            return m.reply(`Ese tag no me sirve... escribe algo con letras, *Pervertido.*`)
        }

        // BLOQUEO DURO (menores/asco/prohibido): se responde ANTES de tocar la API.
        // El mismo motor bloquea buscar/resolver/autocompletar/lista/cola —
        // esto solo pone el mensaje claro de entrada.
        if (esTagProhibido(cleanTag)) {
            await m.react('🚫')
            return m.reply(`ꕤ *No.* *"${cleanTag}"* está bloqueado — contenido de menores, asqueroso (pedos/escatal) o prohibido no lo toco ni por error.\n> Este filtro NO se apaga: vale para el comando, la lista, la cola y el autocomplete.`)
        }

        // ── DIRECTOS: /r34 tag video|imagen|mix [N] (o /r34vid tag) ──
        // Regla del dueño: el tag SIEMPRE se muestra y él elige el correcto —
        // aunque el nombre tal cual exista (✦). El formato pedido se recuerda
        // (formatoDirecto) y al elegir el tag se manda con él, sin volver a
        // preguntar. Si el tag elegido no tiene nada de ese tipo, el motor cae
        // al menú de formato en vez de matar la búsqueda.
        if (pideVideo || pideImagen || pideMixto) {
            const tipo = pideVideo ? 'video' : pideImagen ? 'imagen' : 'mixto'
            const tope = CAPS[tipo]
            const cantidad = Math.min(N ?? tope, tope)
            const directos = await fetchPosts(cleanTag).catch(() => [])
            const sugeridas = (await suggestTags(cleanTag).catch(() => [])).filter(s => s.tag !== cleanTag)
            if (!directos.length && !sugeridas.length) {
                await m.react('❌')
                return m.reply(`*Cero ${ceroDe(tipo)} encontrados.* 🦈\nNo hay resultados ni tags parecidos para "${cleanTag}".\n\n> Tip: con escribir el nombre basta — yo busco el tag real (ej: *mavuika* → *mavuika_(genshin_impact)*).`)
            }
            const candidatos = []
            if (directos.length) candidatos.push({ tag: cleanTag, count: directos.length, directo: true })
            for (const s of sugeridas) {
                if (candidatos.length >= 7) break
                candidatos.push(s)
            }
            // conteo honesto del menú (negaciones anti-IA/anti-asco, con caché):
            // antes mostrábamos el total del autocomplete (con IA) y el dueño
            // veía 10.007 cuando el filtro de verdad dejaba ~4.000
            await conConteosHonestos(candidatos)
            setSesion(m.chat, { paso: 'tags', tag: cleanTag, tags: candidatos, count: 0, dueno: m.sender, formatoDirecto: { tipo, cantidad } })
            await m.react('✔️')
            const pideN = cantidad !== tope ? ` ${cantidad}` : ''
            return m.reply(textoTags(cleanTag, candidatos, `ꕤ ¿Cuál es el tag correcto de *${cleanTag}*?\n> Al elegirlo lo mando como *${tipo}${pideN}*\n\n`))
        }

        // ── DEFAULT (la idea del dueño): /r34 tag → pregunta el formato ──
        // AUTORESOLVE: prueba el tag tal cual y si no da nada busca el tag REAL
        // del personaje vía autocomplete. Regla del dueño: el tag SIEMPRE se
        // muestra y él elige — aunque el nombre tal cual exista. El resuelto va
        // de #1 (✦ si es el directo) y detrás los parecidos; SOLO con un único
        // candidato se pasa directo al menú de formato (no hay nada que elegir).
        const resuelto = await resolverTag(cleanTag)
        if (!resuelto) {
            await m.react('❌')
            const sugerencias = await suggestTags(cleanTag)
            if (!sugerencias.length) {
                return m.reply(`*Cero archivos encontrados.* 🦈\nNo hay resultados ni tags parecidos para "${cleanTag}".\n\n> Tip: con escribir el nombre del personaje basta — yo busco el tag real (ej: *mavuika* → *mavuika_(genshin_impact)*).`)
            }
            setSesion(m.chat, { paso: 'tags', tag: cleanTag, tags: sugerencias, count: 0, dueno: m.sender })
            await m.react('✔️')
            return m.reply(textoTags(cleanTag, sugerencias))
        }
        const candidatos = [{ tag: resuelto.tag, count: resuelto.posts.length, directo: resuelto.directo }]
        const parecidos = resuelto.directo ? await suggestTags(cleanTag).catch(() => []) : (resuelto.candidatos || [])
        for (const s of parecidos) {
            if (s.tag === resuelto.tag || candidatos.some(c => c.tag === s.tag)) continue
            candidatos.push(s)
        }
        // conteo honesto de todos los candidatos del menú (con caché)
        await conConteosHonestos(candidatos)
        if (candidatos.length > 1) {
            setSesion(m.chat, { paso: 'tags', tag: cleanTag, tags: candidatos, count: 0, dueno: m.sender, probados: [cleanTag] })
            await m.react('✔️')
            const totalHonesto = await contarPosts(resuelto.tag).catch(() => 0)
            const nota = resuelto.directo
                ? `ꕤ *${resuelto.tag}* tal cual tiene *${(totalHonesto || resuelto.posts.length).toLocaleString('es')} posts* sin IA — ¿es el correcto? Estos también hay:\n\n`
                : `ꕤ Encontré *${candidatos.length} tags* parecidos a *${cleanTag}* en *Rule34*:\n\n> El *#1* es el que más posts tiene.\n\n`
            return m.reply(textoTags(cleanTag, candidatos, nota))
        }
        // conteo PROFUNDO (3 páginas): con 1 página un tag grande mostraba solo
        // la ventana más nueva (99 de mavuika) y parecía que faltaba contenido
        const posts = resuelto.posts.length >= PAGINA
            ? await fetchPosts(resuelto.tag, { paginas: 3, objetivo: 300 })
            : resuelto.posts
        setSesion(m.chat, { paso: 'formato', tag: resuelto.tag, count: posts.length, dueno: m.sender })
        await m.react('✔️')
        return m.reply(`${await resumenHonesto(resuelto.tag, posts.length)}\n\n${textoFormato(resuelto.tag)}`)

    } catch (e) {
        console.error('Error Rule34:', e)
        await m.react('❌')
        delSesionFlexible(m)
        return m.reply(`*Ugh, algo salió mal.* 🛠️\nLa base de datos no responde. Arréglatelas solo.`)
    }
}

handler.help = ['rule34 <tags>']
handler.tags = ['nsfw']
handler.command = ['r34', 'rule34', 'r34vid', 'rule34vid', 'rule', 'rulevid']

export default handler
export { fetchPosts, suggestTags }
