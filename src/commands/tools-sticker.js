// /s · /sticker · /stiker — UNIFICADO (todos los modos viven aquí y comparten
// el mismo flujo: descarga → detecta modo → lib/sticker.js → envío). Los modos
// con audio (/s, /saudio, /sfull, /shd, /smax) comparten la escalera del motor
// y solo cambian sus constantes (techo de segundos, piso de fps, resoluciones).
// Combina: marca personalizada con • o |, soporte de URLs, alias 'stiker',
// ruta rápida webp con addExif y reacciones.
import { sticker, addExif, stickerConAudio, stickerConAudioCompleto, stickerConAudioMax, stickerMaxMudo, stickerMaxEstatico, videoTieneAudio, enviarStickerConAudio, diagnosticoFfmpeg } from '../../lib/sticker.js'
import uploadFile from '../../lib/uploadFile.js'
import uploadImage from '../../lib/uploadImage.js'
import { webp2png } from '../../lib/webp2mp4.js'

const isUrl = (text) => {
    return text.match(new RegExp(/https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&/=]*)(jpe?g|gif|png)/, 'gi'))
}

let handler = async (m, { conn, args, command }) => {
    const userData = global.db.data.users[m.sender] || {}
    const packDefecto = userData.text1 || global.packsticker
    const authorDefecto = userData.text2 || global.packsticker2
    const txt = args.join(' ')

    // ── flags de sonido: 'audio'/'sonido' fuerza el sticker con audio,
    // 'mudo'/'sin audio' fuerza el clásico silencioso. Sin flags, los videos con
    // pista de audio se convierten SOLOS a sticker con sonido — responder /s a un
    // video enviado por /tiktok da el sticker sonando, sin pasos extra.
    const QUIERE_SONIDO = /(?:^|\s)(?:audio|sonido|sound)(?:\s|$)/i
    const QUIERE_MUDO = /(?:^|\s)(?:mudo|sin\s*audio|silent)(?:\s|$)/i
    const sonidoPedido = QUIERE_SONIDO.test(txt)
    const mudoPedido = QUIERE_MUDO.test(txt)
    const txtLimpio = txt.replace(QUIERE_SONIDO, ' ').replace(QUIERE_MUDO, ' ').replace(/\s+/g, ' ').trim()

    // ── modos del sticker con sonido: /sfull aplica su escalera del spec del
    // dueño (30s COMPLETOS, la q lo máximo que baja es a 70, fps como mínimo 48,
    // resolución a 128 y, si NI CON ESO, último recurso: fps 40 y se envía como
    // quedó); /s, /saudio y /shd comparten la lógica premium (fps NATIVOS sin
    // tocar, calidad hasta 80, resolución hasta 256). El dispatcher ya normaliza
    // el comando a minúsculas — /StickerFull funciona.
    const cmdNombre = (command || '').toLowerCase()
    const modoFull = cmdNombre === 'sfull' || cmdNombre === 'stickerfull'
    // /smax — máxima calidad (spec del owner): la calidad y la resolución JAMÁS
    // se bajan; lo único que cede son los fps. Sticker con audio: > 10s → EXACTO
    // 10s; más corto → completo.
    const modoMax = cmdNombre === 'smax' || cmdNombre === 'stickermax'

    try {
        let q = m.quoted ? m.quoted : m
        // FIX (sticker citado con sonido): Baileys 7.1.0 no des-envuelve
        // audioStickerMessage al citar (no lo conoce su extractMessageContent),
        // así que un sticker CON sonido citado llegaba como tipo desconocido →
        // caía al mensaje de uso. Se des-envuelve a mano y se conserva su audio
        // interno para re-enviarlo con el nuevo pack/autor.
        let audioInterno = null
        const msgCrudo = q?.msg || q
        if (msgCrudo?.audioStickerMessage?.message?.stickerMessage) {
            const stickerSonoro = msgCrudo.audioStickerMessage.message.stickerMessage
            q = {
                ...q,
                msg: stickerSonoro,
                __stickerAudioInterno: true
            }
            if (stickerSonoro.audioMessage) audioInterno = stickerSonoro.audioMessage
        }
        const mime = (q.msg || q).mimetype || q.mediaType || ''

        // Sin media: intentar URL; si el texto no es URL, explicar el uso
        if (!(/webp|image|video/g.test(mime)) || !q.download) {
            if (args[0] && isUrl(args[0])) {
                await conn.sendMessage(m.chat, { react: { text: '⏳', key: m.key } })
                const stiker = await sticker(false, args[0], packDefecto, authorDefecto).catch(() => null)
                if (!stiker) {
                    await conn.sendMessage(m.chat, { react: { text: '❌', key: m.key } })
                    return conn.reply(m.chat, 'ꕤ No se pudo bajar el sticker desde ese URL...', m)
                }
                await conn.sendMessage(m.chat, { sticker: stiker }, { quoted: m })
                return await conn.sendMessage(m.chat, { react: { text: '✔️', key: m.key } })
            }
            return conn.reply(m.chat, 'ꕤ Envía o cita una imagen, video o sticker para hacer sticker.\n> También acepta URL de imagen: *' + (m.usedPrefix || '.') + 's https://...*.jpg\n> Marca personalizada: *.s pack • autor*\n> Los videos con audio salen con su sonido (hasta 30s), *.s <video> mudo* para el clásico silencioso\n> /smax = calidad al tope (audio de 10s) · /sfull = 30s completos · /shd = máxima calidad', m)
        }

        if (sonidoPedido && /image|webp/i.test(mime)) {
            await conn.reply(m.chat, 'ꕤ Las imágenes no llevan sonido — hago el sticker normal.', m)
        }

        // El límite de 15s solo aplica al sticker *mudo* clásico: los modos con
        // sonido toman los primeros 30s del video, así que videos largos también
        // se convierten. /smax no lo necesita: recorta SOLO a 10s por su cuenta.
        if (/video/.test(mime) && (q.msg || q).seconds > 15 && mudoPedido && !modoMax) {
            return conn.reply(m.chat, 'ꕤ Para sticker *mudo* el video no puede durar más de 15 segundos.', m)
        }

        await conn.sendMessage(m.chat, { react: { text: '⏳', key: m.key } })

        const buffer = await q.download()
        if (!buffer) return conn.reply(m.chat, 'ꕤ No se pudo descargar el archivo.', m)

        const marca = txtLimpio
            ? txtLimpio.split(/[\u2022|]/).map(p => p.trim())
            : [packDefecto, authorDefecto]
        const pack = marca[0] || packDefecto
        const author = marca[1] || authorDefecto

        let stiker
        let causaSonido = null
        let causaMax = null
        if (/webp/i.test(mime)) {
            // Ruta rápida: solo cambiar pack/autor sin re-encodar
            stiker = await addExif(buffer, pack, author).catch(() => null)
            // Si falla el Exif, re-encodar vía webp2png
            if (!stiker) {
                const out = await webp2png(buffer).catch(() => null)
                if (out) stiker = await sticker(false, out, pack, author).catch(() => null)
            }
            // FIX (sticker citado con sonido): si el sticker citado TRAÍA audio
            // interno, re-enviarlo CON su sonido (antes: re-etiquetar lo dejaba
            // mudo y parecía que el comando "no funcionaba"). El audioMessage
            // citado ya vive en el servidor de WhatsApp — el sender lo re-usa
            // sin re-subirlo (forma { audioMessage }).
            if (stiker && audioInterno && !mudoPedido) {
                const betaOk = await enviarStickerConAudio(conn, m.chat, stiker, { audioMessage: audioInterno }, m).catch((e) => {
                    console.error('Sticker citado con sonido:', e?.message || e)
                    return false
                })
                if (betaOk) return await conn.sendMessage(m.chat, { react: { text: '✔️', key: m.key } })
                // si falla, cae al sticker mudo de abajo (re-etiquetado)
            }
        } else {
            // ── sticker CON SONIDO: el video con pista de audio sale solo con
            // sonido (o si se pidió el flag 'audio'); 'mudo' conserva el clásico
            // silencioso. El motor de lib/sticker.js embebe el audio DENTRO del
            // mp4 (mecanismo oficial de WhatsApp) y lo devuelve dentro del tope;
            // si el envío estándar falla, cae el sticker clásico sin romper.
            if (!mudoPedido && /video/i.test(mime)) {
                const vaConSonido = sonidoPedido || await videoTieneAudio(buffer).catch(() => false)
                if (vaConSonido) {
                    // /sfull usa SU escalera del spec (q 80→70, fps →48, res →128,
                    // último recurso fps 40 como quedó); /s, /saudio y /shd la
                    // variante premium (fps nativos, calidad hasta 80, res hasta
                    // 256); /smax fija calidad y resolución al MÁXIMO (solo ceden fps)
                    const fnAudio = modoFull ? stickerConAudioCompleto : modoMax ? stickerConAudioMax : stickerConAudio
                    const conSonido = await fnAudio(buffer).catch((e) => {
                        causaSonido = e?.message || String(e)
                        console.error('Sticker con sonido:', e)
                        return null
                    })
                    if (conSonido && Buffer.isBuffer(conSonido.sticker) && conSonido.audio) {
                        // aviso explícito si el sticker salió recortado (nada de recortes silenciosos)
                        const segVideo = Number((q.msg || q).seconds) || 0
                        if (segVideo && conSonido.audio.seconds < segVideo - 1) {
                            await conn.reply(m.chat, `⚠️ El sticker salió de ${conSonido.audio.seconds}s de ${segVideo}s: no cupo completo en 1MB.`, m)
                        }
                        const betaOk = await enviarStickerConAudio(conn, m.chat, conSonido.sticker, conSonido.audio, m).catch((e) => {
                            causaSonido = `envío: ${e?.message || e}`
                            console.error('Sticker con sonido (envío):', e)
                            return false
                        })
                        if (betaOk) {
                            // Solo la reacción 🔊 — el dueño pidió QUITAR el mensaje
                            // que salía al hacer los stickers. El sonido suena al
                            // TOCAR el sticker (comportamiento oficial de WhatsApp).
                            return await conn.sendMessage(m.chat, { react: { text: '🔊', key: m.key } })
                        }
                        // el envío sonoro falló: se avisa la causa y cae al mudo
                        await conn.reply(m.chat, `⚠️ El sticker con sonido no salió (${causaSonido}) — te mando el sticker sin audio.`, m)
                        await conn.sendMessage(m.chat, { sticker: conSonido.sticker }, { quoted: m })
                        return await conn.sendMessage(m.chat, { react: { text: '✔️', key: m.key } })
                    }
                }
            }
            // 1) Conversión local. /smax tiene ruta propia: imágenes y webp a
            // calidad 100 sin escalera; videos mudos a mp4 con calidad 90 y
            // 512px FIJAS (solo ceden fps). El resto, la clásica con ffmpeg.
            if (modoMax) {
                stiker = await (/video/i.test(mime)
                    ? stickerMaxMudo(buffer, false)
                    : stickerMaxEstatico(buffer, false, pack, author)
                ).catch((e) => {
                    causaMax = e?.message || String(e)
                    console.error('Sticker /smax:', e)
                    return null
                })
            } else {
                stiker = await sticker(buffer, false, pack, author).catch(() => null)
            }
            // 2) Respaldo: subir a servidor web y convertir allá
            if (!stiker && !modoMax) {
                const out = /image/g.test(mime)
                    ? await uploadImage(buffer).catch(() => null)
                    : await uploadFile(buffer).catch(() => null)
                if (out) stiker = await sticker(false, out, pack, author).catch(() => null)
            }
        }

        if (!stiker || !Buffer.isBuffer(stiker)) {
            await conn.sendMessage(m.chat, { react: { text: '❌', key: m.key } })
            // Nada de culpar a ffmpeg a ciegas: se muestra la CAUSA REAL de la ruta
            // con sonido y ffmpeg solo se señala si de verdad no responde.
            const diag = diagnosticoFfmpeg()
            let detalle = 'ꕤ No se pudo crear el sticker.'
            if (causaMax) detalle += `\n> Causa (/smax): *${causaMax}*`
            if (causaSonido) detalle += `\n> Causa (modo con sonido): *${causaSonido}*`
            if (diag.ffmpeg) detalle += `\n> ffmpeg OK en el bot: ${diag.version || '(sin versión)'}`
            else detalle += '\n> ffmpeg NO responde en este entorno — instala ffmpeg: *pkg install ffmpeg* (Termux) o *sudo apt install ffmpeg* (Linux).'
            return conn.reply(m.chat, detalle, m)
        }

        // El video tenía audio pero la ruta sonora falló en el MOTOR (no en el
        // envío): avisar en vez de entregar el mudo en silencio — así el owner
        // ve la causa real (p.ej. 'no cabía en 1MB') y no 'sigue igual'.
        if (causaSonido && /video/i.test(mime) && !mudoPedido) {
            await conn.reply(m.chat, `⚠️ El sticker con sonido no salió (${causaSonido}) — te mando el sticker sin audio.`, m)
        }
        await conn.sendMessage(m.chat, { sticker: stiker }, { quoted: m })
        await conn.sendMessage(m.chat, { react: { text: '✔️', key: m.key } })

    } catch (e) {
        console.error('Error sticker:', e)
        conn.reply(m.chat, 'ꕤ Ocurrió un error al procesar el sticker.', m)
    }
}

handler.help = ['sticker <img|url>', 'stiker', 's|saudio <video> — completo con audio, fps nativos', 'sfull <video> — 30s completos: la q lo máximo que baja es a 70, fps como mínimo 48, resolución a 128; si NI con eso, fps 40 y se envía como quedó', 'shd|saudiohd <video> — máxima calidad: fps intactos, calidad→80, res→256', 'smax <img|video> — CALIDAD AL TOPE: ni calidad ni resolución bajan JAMÁS (solo ceden fps); audio con techo de 10s exactos']
handler.tags = ['stickers']
handler.command = ['s', 'sticker', 'stiker', 'saudio', 'sfull', 'stickerfull', 'shd', 'stickerhd', 'saudiohd', 'smax', 'stickermax']
handler.register = true

export default handler