// /r34 — REHECHO DESDE 0 (v2). La idea del dueño:
//   · /r34 <tag>            → pregunta ¿videos, imágenes o mixto? (menú)
//   · /r34 <tag> video [N]  → directo VIDEOS (máx 50; aliases r34vid/rule34vid/rulevid)
//   · /r34 <tag> imagen [N] → directo IMÁGENES (máx 50)
//   · /r34 <tag> mix [N]    → directo MIXTO (máx 25 de cada)
//   · 0 resultados          → lista de tags parecidos numerada
//   · ANTI-IA               → nada de resultados hechos/tocados por IA
//   · EN PRIVADO            → el proceso corre completo ANTES de enviar y al
//                             final eliges a qué grupo mandarlo (0 = este chat)
//   · RESPUESTAS con DOS rutas que comparten el motor manejarRespuesta():
//       RUTA 1: número/respuesta suelta (atendida por _r34flow.js, before)
//       RUTA 2: */r34 <respuesta>* — ESTE archivo (pasa por el mismo camino que
//               el comando, funciona aunque el before no se llegue a ejecutar)
import {
    fetchPosts, suggestTags, resolverTag, buscar, enviar, pedirGrupo, setSesion, delSesionFlexible,
    getSesionFlexible, manejarRespuesta, esTagProhibido,
    parsearLista, limpiarLinea, parsearOpcionesLista, iniciarWizard,
    resumenTag, textoFormato, textoTags, CAPS, PAGINA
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
            return m.reply(`ꕤ Manda la lista: *una línea por personaje*\n\nHoshimi Miyabi\nJane Doe\nKomi Shouko\n\n> Por cada uno te muestro los tags que encontré y eliges qué mandar (*videos/imagenes/mixto*).\n> Numeración (1. 2.), viñetas (- •) o emojis también valen — lo suelto se salta solo.\n> El grupo destino se elige AL FINAL (o *0* para este chat).\n> Pausa entre personajes: *${usedPrefix + command} lista cada 5m*\n> Tienes *10 minutos* para pegarla · (*cancelar* para salir)`)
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
        return m.reply(`Esto... ¿Realmente quieres que haga esto?... *Pervertido.*\n\n> *Ejemplos:*\n*${usedPrefix + command} mika_misono* → te pregunto: ¿videos, imágenes o mixto?\n*${usedPrefix + command} mika_misono video 50* → directo solo vídeos\n*${usedPrefix + command} mika_misono imagen 20* → directo solo imágenes\n*${usedPrefix + command} mika_misono mix 10* → directo mixto\n*${usedPrefix + command} lista* → pegas una lista y personaje por personaje eliges el tag y qué mandar; el grupo se elige al final\n\n> Tip: los tags van con _ en vez de espacios.`)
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

        // BLOQUEO DURO (menores/prohibido): se responde ANTES de tocar la API.
        // El mismo motor bloquea buscar/resolver/autocompletar/lista/cola —
        // esto solo pone el mensaje claro de entrada.
        if (esTagProhibido(cleanTag)) {
            await m.react('🚫')
            return m.reply(`ꕤ *No.* *"${cleanTag}"* está bloqueado — contenido de menores o prohibido no lo toco ni por error.\n> Este filtro NO se apaga: vale para el comando, la lista, la cola y el autocomplete.`)
        }

        // ── DIRECTOS: /r34 tag video|imagen|mix [N] (o /r34vid tag) ──
        if (pideVideo || pideImagen || pideMixto) {
            const tipo = pideVideo ? 'video' : pideImagen ? 'imagen' : 'mixto'
            const tope = CAPS[tipo]
            const cantidad = Math.min(N ?? tope, tope)
            let tagFinal = cleanTag
            let r = await buscar(tipo, cleanTag, cantidad)
            if (!r.medias.length) {
                // AUTORESOLVE: "mavuika" → el tag real "mavuika_(genshin_impact)"
                const resuelto = await resolverTag(cleanTag)
                if (resuelto) {
                    tagFinal = resuelto.tag
                    r = await buscar(tipo, tagFinal, cantidad)
                }
            }
            if (!r.medias.length) {
                await m.react('❌')
                const sugerencias = await suggestTags(tagFinal)
                if (sugerencias.length) {
                    setSesion(m.chat, { paso: 'tags', tag: tagFinal, tags: sugerencias, count: 0, dueno: m.sender })
                    await m.react('✔️')
                    return m.reply(textoTags(tagFinal, sugerencias))
                }
                return m.reply(`*Cero ${ceroDe(tipo)} encontrados.* 🦈\nNo hay resultados para "${tagFinal}".\n\n> Tip: con escribir el nombre basta — yo busco el tag real (ej: *mavuika* → *mavuika_(genshin_impact)*).`)
            }
            await m.react('✔️')
            const cap = tipo === 'video'
                ? `Encontré *${r.videos} vídeo(s)* de *${tagFinal}*... *Pervertido.*`
                : tipo === 'imagen'
                    ? `Encontré *${r.imagenes} imágenes* de *${tagFinal}*... *Pervertido.*`
                    : `Encontré *${r.imagenes} imágenes* y *${r.videos} vídeos* de *${tagFinal}*... *Pervertido.*`
            // EN PRIVADO: todo el proceso corre antes y al final se elige el grupo
            if (esPrivado) return await pedirGrupo(conn, m, r.medias, cap)
            return await enviar(conn, m, r.medias, cap)
        }

        // ── DEFAULT (la idea del dueño): /r34 tag → pregunta el formato ──
        // AUTORESOLVE: prueba el tag tal cual y si no da nada busca el tag REAL
        // del personaje vía autocomplete. Si el tag crudo NO tiene nada útil y
        // hay varios parecidos → MENÚ DE TAGS CON CONTEOS para que el dueño
        // elija (el #1 es el que más posts tiene). Si el tag es exacto y
        // existe → directo al menú de formato, sin pasos de más.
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
        if (!resuelto.directo && resuelto.candidatos.length > 1) {
            setSesion(m.chat, { paso: 'tags', tag: cleanTag, tags: resuelto.candidatos, count: 0, dueno: m.sender, probados: [cleanTag] })
            await m.react('✔️')
            return m.reply(textoTags(cleanTag, resuelto.candidatos, `ꕤ Encontré *${resuelto.candidatos.length} tags* parecidos a *${cleanTag}* en *Rule34*:\n\n> El *#1* es el que más posts tiene.\n\n`))
        }
        // conteo PROFUNDO (3 páginas): con 1 página un tag grande mostraba solo
        // la ventana más nueva (99 de mavuika) y parecía que faltaba contenido
        const posts = resuelto.posts.length >= PAGINA
            ? await fetchPosts(resuelto.tag, { paginas: 3, objetivo: 300 })
            : resuelto.posts
        setSesion(m.chat, { paso: 'formato', tag: resuelto.tag, count: posts.length, dueno: m.sender })
        await m.react('✔️')
        return m.reply(`${resumenTag(resuelto.tag, posts.length)}\n\n${textoFormato(resuelto.tag)}`)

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
