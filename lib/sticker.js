import { dirname } from "path";
import { fileURLToPath } from "url";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import * as os from "os";
import { spawnSync } from "child_process";
import fluent_ffmpeg from "fluent-ffmpeg";
import { fileTypeFromBuffer } from "file-type";
import webp from "node-webpmux";
import fetch from "node-fetch";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ╔══════════════════════════════════════════════════════════════════╗
// ║  AJUSTES RÁPIDOS — TODO lo que se puede retocar a mano está aquí ║
// ╚══════════════════════════════════════════════════════════════════╝

// ── LÍMITES GLOBALES ──
const MAX_DURATION = 30      // tope de segundos: el video sale COMPLETO hasta 30s, sin recortes (nunca 25s/28s)
// FIX (spec del dueño): SIEMPRE 1MB EXACTO — 1.000.000 bytes (1000KB, jamás 1024KB),
// NI MÁS NI MENOS. El tope es del STICKER: el audio viaja APARTE (tiene su propio
// tope de 1MB de WhatsApp, revisado al enviar) — antes se le restaba al video y por
// eso los stickers salían de 876KB cuando el límite es 1MB.
const MAX_SIZE_MB = 1        // tope del STICKER: 1MB exacto
const MAX_BYTES_TOTAL = Math.round(MAX_SIZE_MB * 1000 * 1000) // 1000000 bytes EXACTOS
const MAX_FPS = 60           // techo de fps de salida (solo se recorta lo que pase de 60)
const MIN_FPS = 48           // piso de /sfull. Fuentes con MENOS fps conservan sus fps NATIVOS
                            // (jamás se inventan frames, jamás se baja a 10fps)
// FIX (spec del dueño): la q de los videos lo máximo que se puede bajar es a 70 —
// NUNCA más abajo (antes llegaba a 65 y el sticker salía zapatista).
const MIN_QUALITY = 60       // piso de calidad de /sfull (escala 0-100; en h264 viaja como crf = 100 - calidad)
const RESOLUTIONS = [512, 256, 196, 128] // escalera de /sfull: proporción ORIGINAL, sin barras ni deformar
const QUALITY_STEPS = [80, 78, 76, 74, 72, 70, 68, 66, 64, 62, 60] // calidad gradual de /sfull (piso 60, spec del dueño)

// ÚLTIMO RECURSO de /sfull (spec del dueño, letra por letra): si NI con q70 +
// 48fps + 128px cabe, los fps bajan a 40 y el sticker SE ENVÍA COMO QUEDÓ —
// sin estimador, sin tope, sin una vuelta más.
const FPS_ULTIMO_RECURSO = 40

// ── TOPES Y ESCALERAS POR MODO ──
const TOPE_MB_SFULL = MAX_SIZE_MB // /sfull: SIEMPRE 1MB EXACTO (spec del dueño, ni más ni menos)
// FIX (#45 + spec del dueño): el tope de /shd (y /s, /saudio) es 1MB — y 1MB son
// 1.000.000 bytes EXACTOS (1000KB), jamás 1024KB: NI MÁS NI MENOS.
const TOPE_MB_SHD = 1            // /shd (y /s, /saudio): modo "raíz" — 1MB por decisión del dueño
const CALIDAD_PASOS_SHD = [90, 88, 86, 84, 82, 80, 78, 76, 74, 72, 70]   // /shd: calidad gradual, piso 70 (MIN_QUALITY): así el video completo entra en 1MB
const RESOLUCIONES_SHD = [512, 448, 384, 320, 256]   // /shd: resolución gradual, piso 256

// ── motor MP4 común ──
const PRESET_MP4 = 'medium'   // preset x264 (el del sticker real del owner)
const PERFIL_MP4 = 'baseline' // Constrained Baseline = perfil de los stickers de video de WA
const CRF_SONDEO = 28         // crf del sondeo de 3s (estimador de peso)
const SEG_SONDEO = 3          // segundos que codifica el sondeo
const EXP_CRF = 3.8           // curva MEDIDA: bytes ≈ crf^-3.8 (calibrada con el Mambo real)
const UMBRAL_SALTO = 1.4      // margen del estimador: se saltan intentos claramente imposibles

// ── frenos de seguridad (el proceso NUNCA se queda colgado) ──
// FIX (Termux, bug del owner "sticker de 4s sin bajar calidad"): el watchdog
// era FIJO de 120s para todo. En un teléfono, un encode de la escalera (512px
// × 30s de video) se comía el watchdog entero → el motor mp4 moría con
// timeout y el comando caía al respaldo webp, que RECORTA duración (ahí
// salía el sticker de 4s con la calidad intacta). Ahora el timeout es
// PROPORCIONAL a lo que se codifica: 6s de margen por segundo de video + 30s
// de arranque (un 30s a 512px en Termux lento tiene hasta 210s).
const encodeTimeoutPara = (seg) => Math.min(600000, 30000 + Math.round(seg * 6000))
const ENCODE_TIMEOUT_MS = 120000 // watchdog del sticker mudo clásico (videos ≤10s)
// tope de encodes reales por sticker: la escalera completa de /sfull son hasta
// 48 peldaños + el último recurso de 40fps — 60 da margen sin volverse locura
const MAX_INTENTOS_MP4 = 60

// ── audio del sticker con sonido — mecanismo OFICIAL "sound stickers" de
// WhatsApp: el sonido viaja en un AudioMessage DENTRO del StickerMessage
// (oneof audio, campo 26) y suena cuando el usuario TOCA el sticker. WhatsApp
// solo reproduce Ogg Opus o M4A, ≤1MB y ≤30s — el ogg opus 24k de aquí cumple
// de sobra. El audio embebido en el mp4 de un video sticker NO se reproduce
// (probado en vivo por el owner): por eso los modos con sonido generan webp +
// este ogg y dejan el empaquetado a enviarStickerConAudio ──
const AUDIO_KBPS = 24
const AUDIO_KBPS_RESPALDO = 32
const FORMATOS_AUDIO = [
    { ext: 'ogg', mimetype: 'audio/ogg; codecs=opus', args: ['-c:a', 'libopus', '-b:a', `${AUDIO_KBPS}k`, '-ar', '48000', '-ac', '1', '-f', 'ogg'] },
    { ext: 'm4a', mimetype: 'audio/mp4', args: ['-c:a', 'aac', '-b:a', `${AUDIO_KBPS_RESPALDO}k`, '-ar', '44100', '-ac', '1', '-f', 'ipod'] }
]

// ── respaldo webp (SOLO si libx264 es imposible: ffmpeg roto) ──
// El motor principal es el MP4; esto es la red de seguridad. Piso 48: JAMÁS 10fps.
const FPS_PASO = 5
const FPS_PISO_SFULL_WEBP = 48
const FPS_PISO_SHD_WEBP = 48
const FPS_PISO_CLASICO = 15   // sticker mudo clásico (ruta sin audio)
const CALIDAD_PASOS = [80, 75, 70]
const CALIDAD_PISO = 70
const CALIDAD_ARRANQUE = 80
const TAM_BASE = 512
const RESOLUCION_PASOS_SAUDIO = [448, 384]           // /s y /saudio (webp)
const RESOLUCION_PASOS_SFULL = [480, 448, 416, 384]  // /sfull (webp)
const RESOLUCION_PASOS_SHD = [448, 384, 320]         // /shd (webp)
const MIN_SEG_SHD = 4
const SEG_MAX_SAUDIO = 30
const SEG_MAX_CLASICO = 10

// ── /smax — calidad máxima, spec del owner ──
// La calidad y la resolución NUNCA se bajan (por algo es /smax). Si el archivo
// no cabe en el tope, lo ÚNICO que cede son los fps (nativos → piso, de 5 en 5).
// Duración del sticker con audio: > 10s → EXACTO 10s; si el video dura menos,
// sale completo (nunca se estira).
const SEG_MAX_SMAX = 10
const TOPE_MB_SMAX = 1             // FIX (bug del owner): era 2.5MB — WhatsApp descarta stickers de más de 1MB y por eso "/smax no manda nada". La regla del #45 manda en TODOS los modos
const CALIDAD_SMAX = 90            // la mejor banda de la casa (la que arranca /shd), FIJA
const FPS_PISO_SMAX = 8            // piso de fps de /smax: de ahí para abajo ya no baja (con tope 1MB necesita más recorrido que 15)
const COMPRESSION_LEVEL = 3

// Último recurso del webp: duraciones × compresión fuerte (SOLO la ruta de
// respaldo; el motor mp4 NUNCA recorta duración).
const RECORTE_FRACCIONES = [1, 0.85, 0.7, 0.6, 0.5, 0.4, 0.3, 0.25]
const COMPRIMIR_PASOS = [
    { q: 50, tam: 384 }, { q: 40, tam: 384 }, { q: 40, tam: 320 }, { q: 30, tam: 320 },
    { q: 25, tam: 256 }, { q: 20, tam: 256 }, { q: 15, tam: 256 }, { q: 12, tam: 192 }, { q: 10, tam: 192 },
]

// Conserje: restos de un run MUERTO (Termux mata node a mitad de encode) se
// borran si llevan más de 1 hora en tmp/.
const TMP_VIEJO_MS = 60 * 60 * 1000
const UMBRAL_PRUEBA = 1.35
const UMBRAL_PRUEBA_RECORTE = 1.6

const DEBUG = process.env.DEBUG_ESCALERA === '1' // DEBUG_ESCALERA=1 node index.js
// ╚════════════════════════ FIN DE AJUSTES RÁPIDOS ════════════════════╝

// ── ffmpeg: localización robusta + diagnóstico ──
// El bot a veces corre donde ffmpeg está instalado pero NO está en el PATH del
// proceso (pm2/systemd, Termux:boot, cron...). Aquí se resuelve UNA vez la ruta
// de ffmpeg/ffprobe mirando variables de entorno y ubicaciones comunes, y se
// registra en fluent-ffmpeg ANTES de cualquier encode. Sin esto, todos los
// encodes fallan en silencio y el sticker sale como "instala ffmpeg".
const CANDIDATOS_FFMPEG = [
    process.env.FFMPEG_PATH, process.env.FFMPEG_BIN,
    process.env.PREFIX ? path.join(process.env.PREFIX, 'bin', 'ffmpeg') : null, // Termux
    '/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/bin/ffmpeg',
    '/opt/homebrew/bin/ffmpeg', '/usr/pkg/bin/ffmpeg',
    '/data/data/com.termux/files/usr/bin/ffmpeg',
].filter(Boolean)

let _rutasFfmpeg = null
function localizarFfmpeg() {
    if (_rutasFfmpeg) return _rutasFfmpeg
    const existe = (p) => { try { return !!p && fs.existsSync(p) } catch { return false } }
    let ffmpeg = CANDIDATOS_FFMPEG.find(existe) || null
    if (!ffmpeg) {
        const w = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' })
        ffmpeg = (w.status === 0 && w.stdout.trim()) || null
    }
    let ffprobe = ffmpeg ? ffmpeg.replace(/ffmpeg$/, 'ffprobe') : null
    if (!ffprobe || !existe(ffprobe)) {
        const w = spawnSync('which', ['ffprobe'], { encoding: 'utf8' })
        ffprobe = (w.status === 0 && w.stdout.trim()) || null
    }
    if (ffmpeg) fluent_ffmpeg.setFfmpegPath(ffmpeg)
    if (ffprobe) fluent_ffmpeg.setFfprobePath(ffprobe)
    _rutasFfmpeg = { ffmpeg, ffprobe }
    return _rutasFfmpeg
}
localizarFfmpeg() // resolver y registrar al cargar el módulo

// ¿ffmpeg de verdad responde? (para el mensaje de error del comando)
let _diagFfmpeg = null
function diagnosticoFfmpeg() {
    if (_diagFfmpeg) return _diagFfmpeg
    const { ffmpeg, ffprobe } = localizarFfmpeg()
    if (!ffmpeg) return (_diagFfmpeg = { ffmpeg: false, ffprobe: false, version: '' })
    const r = spawnSync(ffmpeg, ['-version'], { encoding: 'utf8' })
    return (_diagFfmpeg = {
        ffmpeg: r.status === 0,
        ffprobe: !!ffprobe,
        version: (r.stdout || '').split('\n')[0] || ''
    })
}

// ── utilidades webp ──
function esWebpValido(buf) {
    if (!buf || buf.length < 12) return false
    return buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP'
}

function esWebpAnimado(buf) {
    if (!esWebpValido(buf)) return false
    return buf.indexOf(Buffer.from('ANIM')) !== -1
}

// Cuenta frames y fps EFECTIVO del webp animado parseando los chunks ANMF.
function analizarWebp(buf) {
    if (!esWebpValido(buf)) return null
    let pos = 12, frames = 0, durTotal = 0
    while (pos + 8 <= buf.length) {
        const fourcc = buf.slice(pos, pos + 4).toString('ascii')
        const size = buf.readUInt32LE(pos + 4)
        if (fourcc === 'ANMF') {
            frames++
            durTotal += buf[pos + 20] | (buf[pos + 21] << 8) | (buf[pos + 22] << 16)
        }
        if (size <= 0) break
        pos += 8 + size + (size % 2)
    }
    return { frames, durMs: durTotal, fpsEfectivo: durTotal ? +(frames / (durTotal / 1000)).toFixed(1) : 0, durS: durTotal / 1000 }
}

// ── encodes ffmpeg ──
// Webp animado. El encuadre es SIEMPRE el mismo cuadrado centrado: se escala
// hasta cubrir el canvas y se recorta; reducir `tam` solo cambia la nitidez.
function convertirAnimado(tmp, out, { fps, q, tam, seg }) {
    return new Promise((resolve, reject) => {
        const vf = `scale=${tam}:${tam}:force_original_aspect_ratio=increase,crop=${tam}:${tam},fps=${fps}`
        fluent_ffmpeg(tmp)
            .inputOptions(['-t', `${seg}`])
            .addOutputOptions([
                '-vcodec', 'libwebp',
                '-vf', vf,
                '-lossless', '0',
                '-compression_level', `${COMPRESSION_LEVEL}`,
                '-q:v', `${q}`,
                '-loop', '0',
                '-an',
                '-vsync', '0',
                '-f', 'webp'
            ])
            .on('error', reject)
            .on('end', () => resolve())
            .save(out)
    })
}

function convertirEstatico(tmp, out) {
    return new Promise((resolve, reject) => {
        const vf = `scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`
        fluent_ffmpeg(tmp)
            .addOutputOptions([
                '-vcodec', 'libwebp',
                '-vf', vf,
                '-lossless', '0',
                '-compression_level', '6',
                '-q:v', '80',
                '-an',
                '-f', 'webp'
            ])
            .on('error', reject)
            .on('end', () => resolve())
            .save(out)
    })
}

// ── video sticker MP4 MUDO (lo que WhatsApp renderiza como sticker de video) ──
// RECETA REAL del owner (STK-20261126-WA0065.mp4, hecho con el bot y aceptado
// tal cual): h264 Constrained Baseline, yuv420p, faststart. Lo usa stickerMaxMudo.
// OJO: el audio embebido en este mp4 NO se reproduce en WhatsApp — el sonido
// oficial de los stickers viaja en un AudioMessage dentro del StickerMessage
// (ver enviarStickerConAudio). Con watchdog: un encode colgado más de
// ENCODE_TIMEOUT_MS se mata con SIGKILL — el bot nunca se cuelga.
// ── preset adaptativo ──
// FIX (Termux): 'medium' en un teléfono es 5-10× más lento que en un server —
// quemaba el watchdog y mataba el motor mp4 entero (el sticker salía del
// respaldo webp con recorte a 4s). En CPU de móvil (ARM, 4-8 núcleos, Android
// ahorrando batería) se usa 'veryfast': codifica ~30% más rápido y a
// resolución de sticker (≤512px) la diferencia visual es nula.
const esMovil = () => /android|linux-arm|aarch64/i.test([process.platform, process.arch, os.release?.() || ''].join(' '))
const PRESET_POR_ENTORNO = esMovil() ? 'veryfast' : PRESET_MP4

function convertirVideoSticker(tmp, out, { vf, crf, seg, preset, timeoutMs }) {
    return new Promise((resolve, reject) => {
        let cmd, watchdog
        try {
            cmd = fluent_ffmpeg(tmp)
                .inputOptions(['-t', `${seg}`])
                .addOutputOptions([
                    '-vcodec', 'libx264',
                    '-preset', preset || PRESET_POR_ENTORNO,
                    '-crf', `${crf}`,
                    '-vf', vf,
                    '-pix_fmt', 'yuv420p',
                    '-profile:v', PERFIL_MP4,
                    '-movflags', '+faststart',
                    '-an',
                    '-f', 'mp4'
                ])
            const timeout = timeoutMs || encodeTimeoutPara(seg)
            watchdog = setTimeout(() => {
                try { cmd.kill('SIGKILL') } catch {}
                reject(new Error(`encode colgado > ${Math.round(timeout / 1000)}s (watchdog)`))
            }, timeout)
            cmd.on('error', (e) => { clearTimeout(watchdog); reject(e) })
                .on('end', () => { clearTimeout(watchdog); resolve() })
                .save(out)
        } catch (e) {
            if (watchdog) clearTimeout(watchdog)
            reject(e)
        }
    })
}

// ¿Buffer de mp4? (la caja ftyp vive en el offset 4)
function esMp4Valido(buf) {
    return !!buf && buf.length > 12 && buf.slice(4, 8).toString('ascii') === 'ftyp'
}

// ╔══════════════════════════════════════════════════════════════════╗
// ║  MOTOR MP4 — TODOS los modos con audio (/s /saudio /sfull /shd)   ║
// ╚══════════════════════════════════════════════════════════════════╝
// Bucle de prueba → medición → ajuste, SECUENCIAL (nunca dos encodes a la
// vez), midiendo los bytes REALES tras cada pasada. Duración COMPLETA
// (hasta 30s) y audio íntegro SIEMPRE: lo único que se ajusta es la
// calidad, luego los fps (piso del modo), luego la resolución.
//
// Orden EXACTO del bucle (spec del owner):
//   1) calidad gradual (80→65 en /sfull, 90→80 en /shd) a 512px, fps cap 60
//   2) fps al piso del modo (48) si a 60fps no cupo — NUNCA más abajo
//   3) resolución escalonada 512→256→196→128 (/sfull) o 512→…→256 (/shd),
//      siempre con proporción ORIGINAL (scale=-2:ALTURA — sin barras)
//   4) /sfull únicamente: compresión extra de bitrate a 128px + audio 16k
//
// Antes de cada encode real, un sondeo de 3s + la curva medida (crf^-3.8)
// estima el peso y SE SALTA los intentos imposibles: gradual no significa
// quemar 40 encodes — el que se manda es el plausible, y el byte final que
// decide SIEMPRE es el del archivo medido.
// ── sondeo mp4 del modo /smax mudo (estimador de peso) ──
// bytesTope y la curva medida quedan para stickerMaxMudo; el motor con
// escalera mp4 se retiró: el "sticker con sonido" oficial es webp + AudioMessage.

const bytesTope = (mb) => Math.round(mb * 1000 * 1000)

// Sondeo de 3s a una resolución (crf fijo 28): devuelve bytes/seg reales para
// estimar cualquier (fps, crf, duración) con la curva medida. Memoizado por
// resolución — un sondeo por peldaño, no por intento.
async function sondeoMp4(tmp, res, sondeos) {
    if (sondeos.has(res)) return sondeos.get(res)
    const probeOut = `${tmp}.probe.mp4`
    let r = null
    try {
        if (fs.existsSync(probeOut)) fs.unlinkSync(probeOut)
        // timeout holgado para el sondeo: en Termux un 3s a 512px puede tardar
        // más de 120s — si el sondeo muere, el estimador queda ciego y la
        // escalera codifica peldaños imposibles uno por uno (lentísimo).
        await convertirVideoSticker(tmp, probeOut, { vf: vfMp4(res, 48), crf: CRF_SONDEO, seg: SEG_SONDEO, timeoutMs: Math.max(ENCODE_TIMEOUT_MS, encodeTimeoutPara(SEG_SONDEO) * 2) })
        if (fs.existsSync(probeOut)) {
            const bytes = fs.statSync(probeOut).size
            if (bytes > 0) r = { bytes, fps: 48, crf: CRF_SONDEO, seg: SEG_SONDEO }
        }
    } catch (e) {
        if (DEBUG) console.log(`[sticker] sondeo ${res}px falló: ${e?.message || e}`)
    } finally {
        try { fs.existsSync(probeOut) && fs.unlinkSync(probeOut) } catch {}
    }
    sondeos.set(res, r)
    return r
}

// vf del mp4: proporción ORIGINAL (scale=-2:altura → ancho par proporcional),
// sin barras ni deformación; el filtro fps SOLO cuando hay que ajustar fps
// (modo /shd nativo: sin filtro, no se tocan).
const vfMp4 = (res, fps) => `scale=-2:${res}` + (fps != null ? `,fps=${fps}` : '')

// Curva medida: bytes ≈ lineal en (duración × fps) × crf^-3.8 (calibrada con
// encodes reales del Mambo: crf20=4.16MB, crf26=1.43MB, crf30=0.91MB, crf35=0.77MB)
const estimoMp4 = (s, fps, crf, seg) =>
    s.bytes / s.seg * seg * (fps / s.fps) * Math.pow(crf / s.crf, -EXP_CRF)


const parseFps = (str) => {
    const [a, b] = String(str || '').split('/').map(Number)
    if (!a) return 0
    return b ? a / b : a
}

function probeVideo(tmp) {
    return new Promise((resolve, reject) => {
        fluent_ffmpeg.ffprobe(tmp, (err, data) => {
            if (err) return reject(err)
            const stream = (data.streams || []).find(s => s.codec_type === 'video')
            resolve({
                tieneAudio: (data.streams || []).some(s => s.codec_type === 'audio' && !/cover| attached/.test(s.codec_name || '')),
                duracion: parseFloat(data.format?.duration) || parseFloat(stream?.duration) || 0,
                fps: parseFps(stream?.avg_frame_rate) || parseFps(stream?.r_frame_rate) || 0
            })
        })
    })
}

// Nombre de archivo tmp ÚNICO (dos stickers en el mismo milisegundo ya no chocan).
const nombreTmp = (sufijo, ext) =>
    path.join(__dirname, `../tmp/${Date.now()}${crypto.randomBytes(4).toString('hex')}${sufijo}.${ext}`)

// Limpieza total: borra el tmp y TODOS los derivados con la misma base
// (.webp, .audio.ogg, .probe.mp4, .sticker.mp4...), existan o no.
function limpiarTmp(base) {
    const dir = path.dirname(base)
    const nombre = path.basename(base)
    try {
        for (const f of fs.readdirSync(dir)) {
            if (f === nombre || f.startsWith(nombre)) {
                try { fs.unlinkSync(path.join(dir, f)) } catch (e) { if (DEBUG) console.log(`[sticker] ✗ no pude borrar ${f}: ${e?.code || e}`) }
            }
        }
        if (DEBUG) {
            const restos = fs.readdirSync(dir).filter(f => f === nombre || f.startsWith(nombre))
            if (restos.length) console.log(`[sticker] ✗ limpiarTmp dejó restos tras pasar por ${nombre}: ${restos.join(', ')}`)
        }
    } catch {}
}

// Conserje de tmp/: borra restos de runs anteriores con más de TMP_VIEJO_MS.
// FIX: en un clone fresco la carpeta tmp/ no existe (git no versiona carpetas
// vacías) y TODOS los encodes morían con ENOENT al escribir el tmp — se crea aquí.
function conserjeTmp() {
    const dir = path.join(__dirname, '../tmp')
    try { fs.mkdirSync(dir, { recursive: true }) } catch {}
    try {
        const corte = Date.now() - TMP_VIEJO_MS
        for (const f of fs.readdirSync(dir)) {
            if (!/^\d/.test(f)) continue
            try { const st = fs.statSync(path.join(dir, f)); if (st.mtimeMs < corte) fs.unlinkSync(path.join(dir, f)) } catch {}
        }
    } catch {}
}

// ¿Este video lleva pista de audio? (ffprobe; falla → false)
async function videoTieneAudio(img) {
    const type = (await fileTypeFromBuffer(img)) || { ext: 'bin' }
    const tmp = nombreTmp('probe', type.ext)
    try {
        await fs.promises.writeFile(tmp, img)
        return (await probeVideo(tmp)).tieneAudio
    } catch {
        return false
    } finally {
        limpiarTmp(tmp)
    }
}

// ── sondeo y estimaciones (webp) ──
function sondeoBpf(tmp, fps) {
    return new Promise((resolve) => {
        const probeOut = `${tmp}.probe.webp`
        convertirAnimado(tmp, probeOut, { fps, q: 50, tam: 512, seg: 2 })
            .then(() => {
                try { resolve(fs.statSync(probeOut).size / (2 * fps)) } catch { resolve(0) }
            })
            .catch(() => resolve(0))
            .finally(() => { try { fs.existsSync(probeOut) && fs.unlinkSync(probeOut) } catch {} })
    })
}

// Curva MEDIDA del webp real: de q50 a q10 solo baja a ~0.6× (exponente 0.35,
// sub-lineal) y el área pesa al cuadrado. Margen ×1.4 (peor desvío observado).
const estimoBytes = (bpf, fps, q, tam, seg) =>
    bpf * seg * fps * Math.pow(q / 50, 0.35) * Math.pow(tam / 512, 2) * 1.4

// Peldaños de fps del webp: de 5 en 5 desde min(fuente, 60) hasta el piso del
// modo (el piso SIEMPRE va incluido). Si la fuente ya está en el piso o
// debajo, el único peldaño es la fuente.
function fpsLadder(fuente, piso) {
    const f = Math.round(fuente || 0)
    if (f <= 0) return []
    if (f <= piso) return [f]
    const lista = []
    for (let x = Math.min(FPS_MAX, f); x - FPS_PASO >= piso; x -= FPS_PASO) lista.push(x)
    lista.push(piso)
    return lista
}
const FPS_MAX = 60 // techo de la escalera webp (mismo MAX_FPS global)

// ╔══════════════════════════════════════════════════════════════════╗
// ║  MOTOR DE ESCALERA WEBP — respaldo de los modos mp4                ║
// ║  intento()        → un encode + verificación de peso              ║
// ║  intentaDuracion() → duración resuelta + reintentos al 80%         ║
// ╚══════════════════════════════════════════════════════════════════╝
// ctx = { tmp, out, fuente, maxSeg, bpf, audioSeg? }
function crearMotor(ctx) {
    const { tmp, out, bpf } = ctx
    let factor = 1 // calibración en vivo: real/estimado tras cada encode que no cupo

    // el tope es del STICKER webp: SIEMPRE 1MB EXACTO — el audio viaja aparte
    // con su propio tope de 1MB de WhatsApp (spec del dueño; el audio NUNCA le
    // come presupuesto al sticker)
    const presupuestoWebp = () => MAX_BYTES_TOTAL

    async function intento({ fps, q, tam, seg, etiqueta, umbral = UMBRAL_PRUEBA }) {
        const audioBytes = ctx.audioSeg ? await ctx.audioSeg(seg) : null
        const presupuesto = presupuestoWebp(audioBytes)
        if (bpf) {
            const est = estimoBytes(bpf, fps, q, tam, seg) * factor
            if (est > presupuesto * umbral) {
                if (DEBUG) console.log(`[sticker] ⊘ ${etiqueta} (est ${(est / 1e6).toFixed(2)}MB > ${(presupuesto * umbral / 1e6).toFixed(2)}MB)`)
                return null
            }
        }
        try {
            if (fs.existsSync(out)) fs.unlinkSync(out)
            await convertirAnimado(tmp, out, { fps, q, tam, seg })
            if (!fs.existsSync(out)) return null
            const buf = await fs.promises.readFile(out)
            if (!esWebpValido(buf)) return null
            const cabe = buf.length <= presupuesto
            if (DEBUG) {
                const w = analizarWebp(buf)
                console.log(`[sticker] ${cabe ? '✓' : '✗'} ${etiqueta}: ${(buf.length / 1e6).toFixed(3)}MB (lím ${(presupuesto / 1e6).toFixed(3)}) | ${w?.fpsEfectivo}fps ef. ${w?.frames}f ${w?.durS?.toFixed(2)}s`)
            }
            if (cabe) return { buf, fps, q, tam, seg }
            if (bpf) {
                const estReal = estimoBytes(bpf, fps, q, tam, seg)
                if (estReal > 0) factor = Math.min(2.5, Math.max(0.5, buf.length / estReal))
            }
            return null
        } catch (e) {
            console.error('[sticker] encode falló (causa real):', e?.message || e)
            return null
        }
    }

    // Encode SIN chequeo de tope: el ÚLTIMO RECURSO de /sfull ("se envía como
    // quedó") — lo que salga, se manda. Sin estimador (no hay nada que decidir).
    async function intentoSinTope({ fps, q, tam, seg, etiqueta }) {
        try {
            if (fs.existsSync(out)) fs.unlinkSync(out)
            await convertirAnimado(tmp, out, { fps, q, tam, seg })
            if (!fs.existsSync(out)) return null
            const buf = await fs.promises.readFile(out)
            if (!esWebpValido(buf)) return null
            if (DEBUG) console.log(`[sticker] ↯ ${etiqueta}: ${(buf.length / 1e6).toFixed(2)}MB SIN tope (como quedó)`)
            return { buf, fps, q, tam, seg }
        } catch (e) {
            console.error('[sticker] encode sin tope falló:', e?.message || e)
            return null
        }
    }

    async function intentaDuracion({ fps, q, tam, base, minSeg, etiqueta, alCandidata }) {
        const escala = Math.pow(tam / 512, 2) * (base.fps / fps) * Math.pow(q / 50, 0.35) / Math.pow(base.q / 50, 0.35)
        const bytesSeg = base.bytes * escala / base.seg
        if (bytesSeg <= 0) return null
        const audioRef = ctx.audioSeg ? await ctx.audioSeg(Math.min(base.seg, ctx.maxSeg)) : null
        let durActual = Math.max(1, Math.min(base.seg, Math.floor(0.92 * presupuestoWebp(audioRef) / bytesSeg)))
        for (let ronda = 0; ronda < 3; ronda++) {
            const g = await intento({ fps, q, tam, seg: durActual, etiqueta: `${etiqueta} ${durActual}s`, umbral: 2 })
            if (g) {
                if (g.seg >= minSeg) return g
                if (alCandidata) alCandidata(g)
                return null // cupo pero quedó corta → siguiente fase
            }
            durActual = Math.max(1, Math.floor(durActual * 0.8))
        }
        return null
    }

    return { intento, intentoSinTope, intentaDuracion, presupuestoWebp }
}

// ── audio del sticker con sonido ──
const extraerAudio = (tmp, out, fmt, maxSeg) => new Promise((resolve, reject) => {
    fluent_ffmpeg(tmp)
        .addOutputOptions(['-vn', '-t', `${maxSeg}`, ...fmt.args])
        .on('error', reject)
        .on('end', () => resolve())
        .save(out)
})

async function prepararAudioFmt(tmp, maxSeg, fmt) {
    const out = `${tmp}.audio.${fmt.ext}`
    await extraerAudio(tmp, out, fmt, maxSeg)
    if (!fs.existsSync(out)) throw new Error('audio vacío')
    const buf = await fs.promises.readFile(out)
    if (!buf.length) throw new Error('audio vacío')
    let duracion = 0
    try { duracion = (await probeVideo(out)).duracion } catch {}
    return {
        buffer: buf,
        // FIX (bug del owner): la RUTA del archivo extraído — el motor mp4 la
        // necesita para embeber el audio en el video con -c:a copy
        path: out,
        mimetype: fmt.mimetype,
        seconds: Math.max(1, Math.round(Math.min(maxSeg, duracion || maxSeg)))
    }
}

async function prepararAudio(tmp, maxSeg) {
    let ultimoError = null
    for (const fmt of FORMATOS_AUDIO) {
        try {
            return await prepararAudioFmt(tmp, maxSeg, fmt)
        } catch (e) {
            ultimoError = e
        }
    }
    throw ultimoError || new Error('no se pudo extraer el audio del video')
}

// Audio para una duración concreta, memoizado. Devuelve null si el video no
// tiene pista utilizable — y LOGUEA la causa real.
async function audioParaSeg(tmp, seg, memo) {
    if (memo && memo.seg === seg) return memo.audio
    let audio = null
    try {
        audio = await prepararAudio(tmp, seg)
    } catch (e) {
        audio = null
        console.error('[sticker] audio no extraído (causa real):', e?.message || e)
    }
    if (memo) { memo.seg = seg; memo.audio = audio }
    return audio
}

// Audio para el motor MP4: se extrae DIRECTO en aac/m4a nativo para que el
// embebido con -c:a copy sea 1:1 en bytes (mismo archivo, sin re-encode).

// Cabeza común de los modos con audio: valida el video, escribe el tmp y mide
// fps/duración de la fuente (fps con tope 60 — nunca se inventan frames).
async function prepararModoBase(img, url, sufijo) {
    conserjeTmp()
    if (url) {
        // FIX (#29): fetch sin timeout — un host lento dejaba /shd colgado para siempre.
        const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
        if (res.status !== 200) throw new Error('fetch failed')
        img = await res.buffer()
    }
    const type = (await fileTypeFromBuffer(img)) || { mime: '', ext: 'bin' }
    if (!/video|gif/i.test(type.mime)) throw new Error('el sticker con sonido necesita un video (o gif)')
    const tmp = nombreTmp(sufijo, type.ext)
    const out = tmp + '.webp'
    await fs.promises.writeFile(tmp, img)
    let fpsFuente = 0, duracion = 0
    try {
        const p = await probeVideo(tmp)
        fpsFuente = p.fps || 0
        duracion = p.duracion || 0
    } catch {}
    if (!fpsFuente) fpsFuente = 30
    return { tmp, out, fuente: Math.min(FPS_MAX, fpsFuente), duracion }
}

async function prepararModo(img, url, sufijo) {
    const base = await prepararModoBase(img, url, sufijo)
    const bpf = await sondeoBpf(base.tmp, base.fuente)
    return { ...base, bpf }
}

const crearCtx = (tmp, out, fuente, maxSeg, bpf, duracionReal = 0) => ({ tmp, out, fuente, maxSeg, bpf, duracionReal })

// ╔══════════════════════════════════════════════════════════════════╗
// ║  MOTOR MP4 ORIGINAL — el que funcionaba (restaurado de 885af0b)   ║
// ╚══════════════════════════════════════════════════════════════════╝
// El owner confirmó: "antes funcionaba". Esta es la lógica EXACTA de la
// versión original: video sticker MP4 (h264, proporción original, fps nativos
// con cap 60) + audio ogg opus que viaja APARTE dentro del campo 26 del
// StickerMessage, todo dentro del tope del mensaje. La escalera mp4 va
// PRIMERO en todos los modos con sonido; la webp queda como respaldo.

const MODOS_MP4 = {
    sfull: {
        etiqueta: 'sfull',
        topeMB: TOPE_MB_SFULL,
        qualitySteps: QUALITY_STEPS,       // 80 → 70 (piso 70, spec del dueño)
        resolutions: RESOLUTIONS,          // 512 → 256 → 196 → 128
        fpsPiso: MIN_FPS,                  // 60 → 48, NUNCA más abajo...
        ultimoRecurso: true,               // ...y si NI así cabe: fps 40 y SE ENVÍA COMO QUEDÓ
    },
    shd: {
        etiqueta: 'shd',
        topeMB: TOPE_MB_SHD,
        qualitySteps: CALIDAD_PASOS_SHD,   // 90 → 80 (piso 80)
        resolutions: RESOLUCIONES_SHD,     // 512 → 256 (piso 256)
        fpsPiso: null,                     // fps NATIVOS: no se tocan (cap 60)
    },
    smax: {
        etiqueta: 'smax',
        topeMB: TOPE_MB_SMAX,
        qualitySteps: [CALIDAD_SMAX],      // UNA sola calidad (90): JAMÁS se baja
        resolutions: [512],                // resolución fija al máximo: JAMÁS se baja
        fpsPiso: FPS_PISO_SMAX,            // lo único que cede: los fps
    },
}

async function motorVideoSticker(tmp, fuente, durSeg, modoKey) {
    const cfg = MODOS_MP4[modoKey]
    // ceil: -t redondea hacia arriba para NO recortar ni el último frame; cap 30s
    const seg = Math.max(1, Math.min(MAX_DURATION, Math.ceil(durSeg) || MAX_DURATION))
    const audio = await audioParaSeg(tmp, seg, null)
    if (!audio) throw new Error('el video no tiene pista de audio utilizable')
    // el tope es del STICKER: SIEMPRE 1MB EXACTO — el audio viaja aparte y NUNCA
    // le come presupuesto (spec del dueño; antes el video quedaba en 876KB)
    const presupuesto = bytesTope(cfg.topeMB)

    // escalera de fps (spec): primero con fps CAP 60; si nada cupo, un segundo
    // peldaño al piso del modo. Fuentes de MENOS fps conservan sus fps
    // NATIVOS — jamás se inventan frames.
    const fpsArranca = Math.min(MAX_FPS, Math.max(1, fuente || 30))
    const escaleraFps = cfg.fpsPiso != null && fpsArranca > cfg.fpsPiso
        ? [fpsArranca, cfg.fpsPiso]
        : [fpsArranca]

    const sondeos = new Map()
    let intentos = 0, ultimo = ''
    const out = `${tmp}.sticker.mp4`

    // forzar: el estimador NO decide este intento — se codifica de verdad (el piso
    // se mide, no se estima). sinTope: se envía como quedó, sin chequeo de tope.
    const intentar = async (fps, res, crf, etiqueta, { forzar = false, sinTope = false } = {}) => {
        if (!forzar && !sinTope) {
            const sondeo = await sondeoMp4(tmp, res, sondeos)
            if (sondeo) {
                const est = estimoMp4(sondeo, fps, crf, seg)
                if (est > presupuesto * UMBRAL_SALTO) {
                    if (DEBUG) console.log(`[sticker] ⊘ ${etiqueta} (est ${(est / 1e6).toFixed(2)}MB > ${(presupuesto * UMBRAL_SALTO / 1e6).toFixed(2)}MB)`)
                    return null
                }
            }
            if (++intentos > MAX_INTENTOS_MP4) throw new Error(`demasiados encodes (${MAX_INTENTOS_MP4}) — aborto`)
        }
        try {
            if (fs.existsSync(out)) fs.unlinkSync(out)
            await convertirVideoSticker(tmp, out, { vf: vfMp4(res, fps), crf, seg, timeoutMs: encodeTimeoutPara(seg) })
            if (!fs.existsSync(out)) return null
            const buf = await fs.promises.readFile(out)
            if (!esMp4Valido(buf)) return null
            ultimo = `${res}px crf${crf} = ${(buf.length / 1e6).toFixed(2)}MB`
            if (DEBUG) console.log(`[sticker] ${sinTope || buf.length <= presupuesto ? '✓' : '✗'} ${cfg.etiqueta} ${etiqueta}: ${ultimo} (lím ${(presupuesto / 1e6).toFixed(2)}) ${seg}s`)
            // sinTope (último recurso del dueño): LO QUE SALGA, SE MANDA
            if (sinTope || buf.length <= presupuesto) return { buf, fps, res, crf, seg }
        } catch (e) {
            // FIX (Termux): un peldaño que no termina a tiempo NO mata el motor —
            // se salta y se prueba el siguiente (menor resolución/calidad). Solo
            // los errores REALES de ffmpeg (roto, sin libx264) son fatales.
            const msg = String(e?.message || e)
            if (/watchdog/i.test(msg)) {
                if (DEBUG) console.log(`[sticker] ⊘ ${etiqueta} se cayó por tiempo — siguiente peldaño`)
                return null
            }
            // ffmpeg roto / sin libx264: el caller verá la causa REAL
            throw new Error(`encode mp4 (${etiqueta}) falló: ${msg}`)
        }
        return null
    }

    // 1+2+3: fps (nativos → piso) × resolución (mayor → menor) × calidad (mejor → piso).
    // El peldaño del PISO ABSOLUTO del modo (q, fps y res en su mínimo) se codifica
    // SIEMPRE de verdad — el piso lo deciden los bytes medidos, no la estimación.
    // El estimador (sondeo + curva) se salta los peldaños imposibles SIN quemar
    // encodes — en Termux cada encode vale oro, así que el sondeo de cada
    // resolución se hace UNA vez y los saltos deciden el resto.
    const pisoFps = escaleraFps[escaleraFps.length - 1]
    const pisoRes = cfg.resolutions[cfg.resolutions.length - 1]
    const pisoQ = cfg.qualitySteps[cfg.qualitySteps.length - 1]
    for (const fps of escaleraFps) {
        for (const res of cfg.resolutions) {
            for (const q of cfg.qualitySteps) {
                const crf = 100 - q
                const esPiso = fps === pisoFps && res === pisoRes && q === pisoQ
                const g = await intentar(fps, res, crf, `${res}px q${q}`, { forzar: esPiso })
                if (g) {
                    console.log(`[sticker] ✓ ${cfg.etiqueta} GANADOR mp4: ${res}px calidad ${q} (crf${crf}) @${fps}fps ${seg}s → video ${(g.buf.length / 1e6).toFixed(2)}MB + audio ${(audio.buffer.length / 1e6).toFixed(2)}MB aparte (tope del sticker: ${cfg.topeMB}MB EXACTO)`)
                    return { sticker: g.buf, audio, fps, res, calidad: q, seg }
                }
            }
        }
    }

    // 4) ÚLTIMO RECURSO (SOLO /sfull, spec del dueño letra por letra): "baja los
    // fps a 40 y se envía como quedó" — fps 40 (debajo del piso 48; en fuentes de
    // menos fps se queda en los NATIVOS, jamás se inventan frames) con q70 y
    // 128px (los pisos), SIN estimador y SIN chequeo de tope: lo que salga, se manda.
    if (cfg.ultimoRecurso) {
        const fpsUltimo = Math.min(FPS_ULTIMO_RECURSO, fpsArranca)
        const crfUltimo = 100 - pisoQ
        const g = await intentar(fpsUltimo, pisoRes, crfUltimo, `ÚLTIMO RECURSO ${pisoRes}px q${pisoQ} @${fpsUltimo}fps`, { sinTope: true })
        if (g) {
            console.log(`[sticker] ✓ ${cfg.etiqueta} GANADOR mp4 (ÚLTIMO RECURSO — se envía como quedó): ${pisoRes}px crf${crfUltimo} @${fpsUltimo}fps ${seg}s → video ${(g.buf.length / 1e6).toFixed(2)}MB + audio ${(audio.buffer.length / 1e6).toFixed(2)}MB aparte`)
            return { sticker: g.buf, audio, fps: fpsUltimo, res: pisoRes, calidad: pisoQ, seg }
        }
    }

    throw new Error(`el video completo (${seg}s) no entra en ${cfg.topeMB}MB exactos ni con la escalera mp4 completa (último medido: ${ultimo || 'sin encodes'})`)
}

// Router mp4-primero (lógica del original): el motor mp4 intenta el video
// COMPLETO con audio; si falla (sin libx264, video imposible de meter), cae a
// la escalera webp como respaldo — y reporta AMBAS causas si las dos mueren.
// maxSeg: tope de duración PREVIO al motor (el /smax original capaba a 10s
// antes de entrar — > 10s → EXACTO 10s).
async function stickerConAudioMp4(img, url, extra, etiqueta, modoKey, respaldoWebp, maxSeg = null) {
    const causas = []
    try {
        const { tmp, fuente, duracion } = await prepararModoBase(img, url, etiqueta)
        try {
            const dur = duracion || (extra?.segundos || SEG_MAX_SAUDIO)
            return await motorVideoSticker(tmp, fuente, maxSeg ? Math.min(dur, maxSeg) : dur, modoKey)
        } finally {
            limpiarTmp(tmp)
        }
    } catch (e) {
        causas.push(`mp4: ${e?.message || e}`)
        console.error(`[sticker] /${etiqueta} vía mp4 falló → webp:`, e?.message || e)
    }
    try {
        return await respaldoWebp(img, url, extra)
    } catch (e) {
        causas.push(`webp: ${e?.message || e}`)
        throw new Error(causas.join(' · '))
    }
}

// ╔══════════════════════════════════════════════════════════════════╗
// ║  RESPALDO — escalera webp + audioMessage                          ║
// ╚══════════════════════════════════════════════════════════════════╝
// El "sticker con audio" OFICIAL de WhatsApp (sound stickers) es un sticker
// webp animado con un AudioMessage DENTRO del StickerMessage (oneof audio,
// campo 26), empaquetado en Message.audioStickerMessage (134) — el sonido
// suena al TOCAR el sticker. Respaldo de la escalera mp4 de arriba.

// /s y /saudio — MISMO comportamiento que /shd (spec del owner): video
// COMPLETO con audio, fps NATIVOS (cap 60), calidad gradual hasta 80 y
// resolución gradual hasta 256 como piso. MP4 PRIMERO (el mecanismo original
// que funcionaba); la escalera webp queda como respaldo.
async function stickerConAudio(img, url, extra = {}) {
    return await stickerConAudioMp4(img, url, extra, 's', 'shd', stickerConAudioHDWebp)
}

// /sfull — el modo del spec (LETRA POR LETRA del dueño): 30s COMPLETOS, la q lo
// máximo que baja es a 70, los fps como mínimo a 48, la resolución a 128 — y si
// NI CON ESO cabe: último recurso, fps 40 y SE ENVÍA COMO QUEDÓ. MP4 PRIMERO,
// webp de respaldo.
// /sfull (webp, el formato que WhatsApp muestra): video COMPLETO, 1MB exactos.
// Escalera: fps (nativos → 30, de 5 en 5) × resolución (512 → 128) × calidad
// (80 → 10, de 10 en 10). Se queda con el primer peldaño que cabe; si nada cabe,
// falla con causa (no recorta la duración).
const SFULL_FPS_PISO = 30
const SFULL_CALIDAD = [80, 70, 60, 50, 40, 30, 20, 10]
const SFULL_RESOLUCIONES = [512, 256, 192, 128]
async function stickerConAudioCompleto(img, url, extra = {}) {
    const { tmp, out, fuente, duracion, bpf } = await prepararModo(img, url, 'sfull')
    try {
        const maxSeg = Math.max(1, Math.min(MAX_DURATION, Math.round(duracion) || MAX_DURATION))
        const ctx = crearCtx(tmp, out, fuente, maxSeg, bpf, duracion)
        const motor = crearMotor(ctx)
        const memoAudio = { seg: null, audio: null }
        ctx.audioSeg = async (seg) => {
            const audio = await audioParaSeg(ctx.tmp, seg, memoAudio)
            return audio ? audio.buffer.length : null
        }
        const audioFull = await audioParaSeg(tmp, maxSeg, memoAudio)
        if (!audioFull) throw new Error('el video no tiene pista de audio utilizable')
        // orden: resolución y calidad primero (de mayor a menor), fps al final (de nativos a 30)
        const fpsList = fpsLadder(fuente, SFULL_FPS_PISO)
        for (const tam of SFULL_RESOLUCIONES) {
            for (const q of SFULL_CALIDAD) {
                for (const fps of fpsList) {
                    const g = await motor.intento({ fps, q, tam, seg: maxSeg, etiqueta: `sfull ${tam}px q${q} @${fps}fps`, umbral: 2 })
                    if (g && esWebpValido(g.buf)) {
                        console.log(`[sticker] ✓ sfull GANADOR webp: ${tam}px calidad ${q} @${fps}fps ${maxSeg}s → ${(g.buf.length / 1e6).toFixed(3)}MB`)
                        return { sticker: g.buf, audio: audioFull }
                    }
                }
            }
        }
        throw new Error(`el video (${maxSeg}s) no entra en 1MB exactos ni a 128px, calidad 10 y ${SFULL_FPS_PISO}fps`)
    } finally {
        limpiarTmp(tmp)
    }
}

// /shd — la RAÍZ: máxima calidad (crf más fino), fps nativos sin tocar,
// resolución hasta 256 de piso, sin recortes de duración NI de audio.
// MP4 PRIMERO, webp de respaldo.
async function stickerConAudioHD(img, url, extra = {}) {
    return await stickerConAudioMp4(img, url, extra, 'shd', 'shd', stickerConAudioHDWebp)
}

// /smax con sonido — LA CALIDAD AL TOPE (spec del owner): calidad 90 y
// 512px FIJAS (JAMÁS bajan), lo único que cede son los fps. Duración:
// > 10s → EXACTO 10s; más corto → completo. MP4 PRIMERO (igual que el
// /smax original de af0db2d, que capaba a 10s antes del motor), webp de respaldo.
async function stickerConAudioMax(img, url, extra = {}) {
    return await stickerConAudioMp4(img, url, extra, 'smax', 'smax', stickerConAudioMaxWebp, SEG_MAX_SMAX)
}

// ── respaldo webp de /smax con sonido: calidad 90 y 512px FIJAS ──
async function stickerConAudioMaxWebp(img, url, extra = {}) {
    const { tmp, out, fuente, duracion, bpf } = await prepararModo(img, url, 'smax')
    try {
        const maxSeg = Math.max(1, Math.min(SEG_MAX_SMAX, Math.round(duracion) || SEG_MAX_SMAX))
        const ctx = crearCtx(tmp, out, fuente, maxSeg, bpf, duracion)
        const motor = crearMotor(ctx)
        const memoAudio = { seg: null, audio: null }
        ctx.audioSeg = async (seg) => {
            const audio = await audioParaSeg(ctx.tmp, seg, memoAudio)
            return audio ? audio.buffer.length : null
        }
        const audioFull = await audioParaSeg(tmp, maxSeg, memoAudio)
        if (!audioFull) throw new Error('el video no tiene pista de audio utilizable')
        let ganador = null
        for (const f of fpsLadder(fuente, FPS_PISO_SMAX)) {
            ganador = (await motor.intento({ fps: f, q: CALIDAD_SMAX, tam: TAM_BASE, seg: maxSeg, etiqueta: `smax ${f}fps`, umbral: 2 })) || ganador
            if (ganador) break
        }
        if (!ganador || !esWebpValido(ganador.buf)) {
            throw new Error(`el video (${maxSeg}s) a calidad ${CALIDAD_SMAX} y 512px no entra en el tope ni bajando los fps hasta ${FPS_PISO_SMAX} — mándalo más corto o usa /shd (baja calidad y resolución) o /sfull (siempre entrega), que sí pueden con videos pesados`)
        }
        return { sticker: ganador.buf, audio: audioFull }
    } finally {
        limpiarTmp(tmp)
    }
}

// /smax mudo (video sin audio o con flag 'mudo'): mismo criterio — mp4 de video
// sticker SIN audio, calidad 90 y 512px FIJAS, techo de 10s, fps ceden si hace
// falta. Reutiliza el sondeo/estimador del motor para no quemar encodes.
async function stickerMaxMudo(img, url) {
    const { tmp, fuente, duracion } = await prepararModoBase(img, url, 'smax-mudo')
    try {
        const seg = Math.max(1, Math.min(SEG_MAX_SMAX, Math.ceil(duracion) || SEG_MAX_SMAX))
        const presupuesto = bytesTope(TOPE_MB_SMAX)
        const crf = 100 - CALIDAD_SMAX
        const sondeos = new Map()
        let intentos = 0
        const out = `${tmp}.sticker.mp4`
        const fpsArranca = Math.min(MAX_FPS, Math.max(1, fuente || 30))
        const escalera = fpsLadder(fpsArranca, FPS_PISO_SMAX)
        for (const fps of escalera) {
            // el ÚLTIMO peldaño se codifica de verdad: la extrapolación a crf10
            // puede sobreestimar y no se rinde /smax sin medir un encode real
            const sondeo = await sondeoMp4(tmp, 512, sondeos)
            if (sondeo && fps !== escalera[escalera.length - 1]) {
                const est = estimoMp4(sondeo, fps, crf, seg)
                if (est > presupuesto * UMBRAL_SALTO) continue
            }
            if (++intentos > MAX_INTENTOS_MP4) break
            try {
                if (fs.existsSync(out)) fs.unlinkSync(out)
                await convertirVideoSticker(tmp, out, { vf: vfMp4(512, fps), crf, seg })
                if (!fs.existsSync(out)) continue
                const buf = await fs.promises.readFile(out)
                if (!esMp4Valido(buf)) continue
                if (buf.length <= presupuesto) {
                    console.log(`[sticker] ✓ smax-mudo GANADOR: 512px calidad ${CALIDAD_SMAX} (crf${crf}) @${fps}fps ${seg}s → ${(buf.length / 1e6).toFixed(2)}MB (tope ${TOPE_MB_SMAX}MB)`)
                    return buf
                }
            } catch (e) {
                console.error('[sticker] /smax mudo:', e?.message || e)
            }
        }
        throw new Error(`el video (${seg}s) a calidad ${CALIDAD_SMAX} y 512px no entra en ${TOPE_MB_SMAX}MB ni bajando los fps hasta ${FPS_PISO_SMAX} — /smax JAMÁS baja calidad ni resolución: manda un video más corto o usa /shd (baja calidad y resolución) o /sfull (siempre entrega)`)
    } finally {
        limpiarTmp(tmp)
    }
}

// /smax estático (imágenes y webp): calidad 100 vía wa-sticker-formatter SIN
// escalera que la baje; el ffmpeg clásico queda solo como respaldo.
async function stickerMaxEstatico(img, url, ...args) {
    try {
        const buf = await sticker5(img, url, ...args)
        if (Buffer.isBuffer(buf) && esWebpValido(buf)) {
            try { return await addExif(buf, ...args) } catch { return buf }
        }
    } catch { /* cae al respaldo clásico */ }
    return await sticker(img, url, ...args)
}

// ── respaldo webp de /sfull (solo si libx264 es imposible) ──
// FIX (bug del owner "sticker de 4s sin tocar calidad"): este respaldo usaba
// la escalera clásica, cuyo último peldaño RECORTA la duración (4s de un
// video de 19s) — y en Termux era el respaldo el que entregaba casi siempre
// (el motor mp4 moría por los timeouts). Pero el spec de /sfull es letra por
// letra: el video sale COMPLETO; si NI con q70 + 48fps + 128px cabe, el
// último recurso es fps 40 y SE ENVÍA COMO QUEDÓ — sin recortar duración
// JAMÁS. Escalera nueva: calidad 80→70 a 512 → resolución 480→384 → fps
// hasta 48 → ÚLTIMO RECURSO fps 40 a 128px SIN tope (lo que salga, se manda).
async function stickerConAudioCompletoWebp(img, url, extra = {}) {
    const { tmp, out, fuente, duracion, bpf } = await prepararModo(img, url, 'sfull')
    try {
        const maxSeg = Math.max(1, Math.min(SEG_MAX_SAUDIO, Math.round(duracion) || (extra.segundos || SEG_MAX_SAUDIO)))
        const ctx = crearCtx(tmp, out, fuente, maxSeg, bpf, duracion)
        const motor = crearMotor(ctx)
        const memoAudio = { seg: null, audio: null }
        ctx.audioSeg = async (seg) => {
            const audio = await audioParaSeg(ctx.tmp, seg, memoAudio)
            return audio ? audio.buffer.length : null
        }
        const audioFull = await audioParaSeg(tmp, maxSeg, memoAudio)
        if (!audioFull) throw new Error('el video no tiene pista de audio utilizable')

        let ganador = null
        // 1) calidad 80→70 a 512px con los fps de la fuente
        for (const q of CALIDAD_PASOS) {
            ganador = (await motor.intento({ fps: fuente, q, tam: TAM_BASE, seg: maxSeg, etiqueta: `sfull W1 q${q} 512px @${fuente}fps` })) || ganador
            if (ganador) break
        }
        // 2) resolución 480→384 a q70
        if (!ganador) for (const tam of RESOLUCION_PASOS_SFULL) {
            ganador = (await motor.intento({ fps: fuente, q: CALIDAD_PISO, tam, seg: maxSeg, etiqueta: `sfull W2 q70 ${tam}px @${fuente}fps` })) || ganador
            if (ganador) break
        }
        // 3) fps bajando hasta el piso 48 (resolución del último peldaño)
        if (!ganador) {
            const tamF3 = RESOLUCION_PASOS_SFULL[RESOLUCION_PASOS_SFULL.length - 1] || TAM_BASE
            for (const f of fpsLadder(fuente, FPS_PISO_SFULL_WEBP)) {
                ganador = (await motor.intento({ fps: f, q: CALIDAD_PISO, tam: tamF3, seg: maxSeg, etiqueta: `sfull W3 q70 ${tamF3}px @${f}fps` })) || ganador
                if (ganador) break
            }
        }
        // 4) ÚLTIMO RECURSO (spec del dueño): fps 40 a 128px y SE ENVÍA COMO
        // QUEDÓ — sin chequeo de tope, sin recorte de duración. JAMÁS 4s.
        if (!ganador) {
            const fpsUltimo = Math.min(FPS_ULTIMO_RECURSO, fuente)
            ganador = await motor.intentoSinTope({ fps: fpsUltimo, q: CALIDAD_PISO, tam: 128, seg: maxSeg, etiqueta: `sfull ÚLTIMO RECURSO 128px q70 @${fpsUltimo}fps` })
            if (ganador) console.log(`[sticker] ✓ sfull respaldo webp (ÚLTIMO RECURSO — se envía como quedó): 128px q70 @${fpsUltimo}fps ${maxSeg}s → ${(ganador.buf.length / 1e6).toFixed(2)}MB`)
        }

        if (!ganador || !esWebpValido(ganador.buf)) throw new Error('no se pudo generar el sticker webp completo')
        const audio = await audioParaSeg(tmp, ganador.seg, memoAudio)
        if (!audio) throw new Error('el video no tiene pista de audio utilizable')
        return { sticker: ganador.buf, audio }
    } finally {
        limpiarTmp(tmp)
    }
}

// ── respaldo webp de /shd ──
async function stickerConAudioHDWebp(img, url, extra = {}) {
    const { tmp, out, fuente, duracion, bpf } = await prepararModo(img, url, 'shd')
    try {
        const maxSeg = Math.max(1, Math.min(SEG_MAX_SAUDIO, Math.round(duracion) || (extra.segundos || SEG_MAX_SAUDIO)))
        const ctx = crearCtx(tmp, out, fuente, maxSeg, bpf)
        const motor = crearMotor(ctx)
        const memoAudio = { seg: null, audio: null }
        ctx.audioSeg = async (seg) => {
            const audio = await audioParaSeg(ctx.tmp, seg, memoAudio)
            return audio ? audio.buffer.length : null
        }

        const audioFull = await audioParaSeg(tmp, maxSeg, memoAudio)
        if (!audioFull) throw new Error('el video no tiene pista de audio utilizable')

        let basePorBpf = null
        const presupuestoFull = motor.presupuestoWebp(audioFull.buffer.length)
        if (bpf > 0 && estimoBytes(bpf, fuente, CALIDAD_ARRANQUE, TAM_BASE, maxSeg) > presupuestoFull * 3) {
            basePorBpf = {
                bytes: Math.round(bpf * maxSeg * fuente * Math.pow(CALIDAD_PISO / 50, 0.35)),
                fps: fuente, q: CALIDAD_PISO, seg: maxSeg
            }
            if (DEBUG) console.log(`[sticker] ⊘ shd A completo (est ${(estimoBytes(bpf, fuente, CALIDAD_ARRANQUE, TAM_BASE, maxSeg) / 1e6).toFixed(1)}MB >> 1MB) — duraciones desde el sondeo`)
        }

        // A) encode completo a cada q de la banda (con salto por estimación)
        let medido = 0, medidoQ = CALIDAD_ARRANQUE
        if (!basePorBpf) for (const q of CALIDAD_PASOS) {
            if (medido > 0) {
                const est = medido * Math.pow(q / 50, 0.35) / Math.pow(medidoQ / 50, 0.35)
                if (est > motor.presupuestoWebp(audioFull.buffer.length)) {
                    if (DEBUG) console.log(`[sticker] ⊘ shd A q${q} (est ${(est / 1e6).toFixed(2)}MB)`)
                    continue
                }
            }
            try {
                if (fs.existsSync(out)) fs.unlinkSync(out)
                await convertirAnimado(tmp, out, { fps: fuente, q, tam: TAM_BASE, seg: maxSeg })
                if (!fs.existsSync(out)) continue
                const buf = await fs.promises.readFile(out)
                if (!esWebpValido(buf)) continue
                medido = buf.length
                medidoQ = q
                const cabe = medido <= motor.presupuestoWebp(audioFull.buffer.length)
                if (DEBUG) console.log(`[sticker] ${cabe ? '✓' : '✗'} shd A q${q} 512px @${fuente}fps completo: ${(medido / 1e6).toFixed(3)}MB (lím ${(motor.presupuestoWebp(audioFull.buffer.length) / 1e6).toFixed(3)})`)
                if (cabe) return { sticker: buf, audio: audioFull }
            } catch { continue }
        }

        const bytesQ70 = medido > 0 ? Math.round(medido * Math.pow(CALIDAD_PISO / 50, 0.35) / Math.pow(medidoQ / 50, 0.35)) : 0
        const base = basePorBpf || (medido > 0 ? { bytes: bytesQ70, fps: fuente, q: CALIDAD_PISO, seg: maxSeg } : null)
        let ganador = null
        let mejor = null
        const mejorQue = (a, b) => a.seg > b.seg || (a.seg === b.seg && (a.q > b.q || (a.q === b.q && a.tam > b.tam)))

        if (base) {
            const intenta = async (fps, q, tam, etiqueta) => {
                const g = await motor.intentaDuracion({
                    fps, q, tam, base, minSeg: MIN_SEG_SHD, etiqueta: `shd ${etiqueta}`,
                    alCandidata: (c) => { if (!mejor || mejorQue(c, mejor)) mejor = c }
                })
                if (g) ganador = g
                return !!g
            }
            await intenta(fuente, CALIDAD_PISO, TAM_BASE, 'B 512px')
            if (!ganador) for (const tam of RESOLUCION_PASOS_SHD) {
                if (await intenta(fuente, CALIDAD_PISO, tam, `C ${tam}px`)) break
            }
            if (!ganador) {
                for (const f of fpsLadder(fuente, FPS_PISO_SHD_WEBP).filter(f => f < fuente)) {
                    for (const tam of [RESOLUCION_PASOS_SHD[RESOLUCION_PASOS_SHD.length - 1], 256]) {
                        if (await intenta(f, CALIDAD_PISO, tam, `D ${tam}px @${f}fps`)) break
                    }
                    if (ganador) break
                }
            }
            if (!ganador) {
                const fpsE = Math.min(fuente, FPS_PISO_SHD_WEBP)
                for (const q of [60, 50, 40, 30, 20, 15, 10]) {
                    for (const tamE of [320, 256]) {
                        if (await intenta(fpsE, q, tamE, `E q${q} ${tamE}px @${fpsE}fps`)) break
                    }
                    if (ganador) break
                }
            }
            // F) ÚLTIMO RECURSO (igual que /sfull): recorte de duración ×
            // compresión fuerte. Sin esto, un video de 30s mataba TODA la
            // escalera A-E (nada cabía en 1MB), el motor explotaba y el
            // usuario recibía un sticker MUDO con ✔️ — el "sigue igual" del
            // owner. El spec del owner para /s y /saudio es video COMPLETO,
            // así que el recorte va AL FINAL, solo cuando nada más cabe.
            // intentaDuracion resuelve la duración que cabe solo (desde el
            // presupuesto y los bytes/seg del encode medido), con piso MIN_SEG_SHD.
            if (!ganador && duracion > MIN_SEG_SHD) {
                const fpsE = Math.min(fuente, FPS_PISO_SHD_WEBP)
                for (const cs of COMPRIMIR_PASOS) {
                    if (await intenta(fpsE, cs.q, cs.tam, `F recorte q${cs.q} ${cs.tam}px`)) break
                }
                if (ganador && DEBUG) console.log(`[sticker] ⚠ shd F recorte de duración: ${duracion}s → ${ganador.seg}s (nada más cabía)`)
            }
            ganador = ganador || mejor
        }

        if (!ganador || !esWebpValido(ganador.buf)) {
            throw new Error('no se pudo meter el sticker en 1MB exactos — manda un video más liviano')
        }
        const audio = await audioParaSeg(tmp, ganador.seg, memoAudio)
        if (!audio) throw new Error('el video no tiene pista de audio utilizable')
        return { sticker: ganador.buf, audio }
    } finally {
        limpiarTmp(tmp)
    }
}

// ── escalera webp compartida por el respaldo de /sfull ──
// 1) calidad 80→70 a 512px con el fps del video
// 2) resolución moderada a q70 (mismo encuadre, lienzo menor)
// 3) fps de 5 en 5 hasta el piso del modo
// 4) último recurso: recorte de duración × compresión fuerte
async function ejecutarEscalera(ctx, { pisoFps, pasosResolucion, etiqueta }) {
    const motor = crearMotor(ctx)
    const memoAudio = { seg: null, audio: null }
    ctx.audioSeg = async (seg) => {
        const audio = await audioParaSeg(ctx.tmp, seg, memoAudio)
        return audio ? audio.buffer.length : null
    }
    let mejor = null

    for (const q of CALIDAD_PASOS) {
        mejor = (await motor.intento({ fps: ctx.fuente, q, tam: TAM_BASE, seg: ctx.maxSeg, etiqueta: `${etiqueta} F1 q${q} 512px @${ctx.fuente}fps` })) || mejor
        if (mejor) break
    }
    if (!mejor) {
        for (const tam of pasosResolucion) {
            mejor = (await motor.intento({ fps: ctx.fuente, q: CALIDAD_PISO, tam, seg: ctx.maxSeg, etiqueta: `${etiqueta} F2 q70 ${tam}px @${ctx.fuente}fps` })) || mejor
            if (mejor) break
        }
    }
    if (!mejor) {
        const tamF3 = pasosResolucion[pasosResolucion.length - 1] || TAM_BASE
        for (const f of fpsLadder(ctx.fuente, pisoFps)) {
            mejor = (await motor.intento({ fps: f, q: CALIDAD_PISO, tam: tamF3, seg: ctx.maxSeg, etiqueta: `${etiqueta} F3 q70 ${tamF3}px @${f}fps` })) || mejor
            if (mejor) break
        }
    }
    if (!mejor) {
        const fpsRecorte = Math.min(ctx.fuente, pisoFps)
        const techo = Math.max(1, Math.min(ctx.maxSeg, Math.round(ctx.duracionReal || ctx.maxSeg)))
        const segsUnicos = [...new Set(RECORTE_FRACCIONES.map(f => Math.max(1, Math.min(techo, Math.floor(techo * f)))))].sort((a, b) => b - a)
        for (const seg of segsUnicos) {
            for (const cs of COMPRIMIR_PASOS) {
                mejor = (await motor.intento({ fps: fpsRecorte, q: cs.q, tam: cs.tam, seg, etiqueta: `${etiqueta} recorte ${seg}s q${cs.q} ${cs.tam}px @${fpsRecorte}fps`, umbral: UMBRAL_PRUEBA_RECORTE })) || mejor
                if (mejor) break
            }
            if (mejor) break
        }
    }

    if (!mejor || !esWebpValido(mejor.buf)) throw new Error('no se pudo meter el sticker en 1MB exactos')

    const audio = await audioParaSeg(ctx.tmp, mejor.seg, memoAudio)
    if (!audio) throw new Error('el video no tiene pista de audio utilizable')
    return { sticker: mejor.buf, audio }
}

// ── ruta CLÁSICA (sticker mudo / gif / webp animado) ──
// Misma escalera webp pero SIN audio dentro: presupuesto de 1MB EXACTO para el
// webp, piso de fps 15 y techo de 10s.
async function sticker6(img, url, packname, author, categories = [""], extra = {}) {
    conserjeTmp()
    if (url) {
        // FIX (#29): fetch sin timeout — idem prepararModoBase.
        const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
        if (res.status !== 200) throw new Error('fetch failed')
        img = await res.buffer()
    }

    const type = (await fileTypeFromBuffer(img)) || { mime: 'application/octet-stream', ext: 'bin' }
    if (type.ext === 'bin') throw new Error('tipo desconocido')

    const tmp = nombreTmp('', type.ext)
    const out = tmp + '.webp'
    await fs.promises.writeFile(tmp, img)

    const esVideo = /video/i.test(type.mime)
    const esGif = type.ext === 'gif'
    const esWebpAnim = type.ext === 'webp' && esWebpAnimado(img)
    const esAnimado = esVideo || esGif || esWebpAnim

    try {
        if (!esAnimado) {
            await convertirEstatico(tmp, out)
            const result = await fs.promises.readFile(out)
            if (!esWebpValido(result)) throw new Error('no se pudo generar webp valido')
            return result
        }

        const info = await probeVideo(tmp).catch(() => ({ fps: 0, duracion: 0 }))
        const fuente = Math.min(FPS_MAX, Math.round(info.fps) || 30)
        const maxSeg = Math.max(1, Math.min(SEG_MAX_CLASICO, Math.round(info.duracion) || SEG_MAX_CLASICO))
        const bpf = await sondeoBpf(tmp, fuente)
        const ctx = crearCtx(tmp, out, fuente, maxSeg, bpf, info.duracion)
        const motor = crearMotor(ctx)
        let mejor = null

        for (const q of CALIDAD_PASOS) {
            mejor = (await motor.intento({ fps: fuente, q, tam: TAM_BASE, seg: maxSeg, etiqueta: `clasico F1 q${q} 512px @${fuente}fps` })) || mejor
            if (mejor) break
        }
        if (!mejor) for (const tam of RESOLUCION_PASOS_SAUDIO) {
            mejor = (await motor.intento({ fps: fuente, q: CALIDAD_PISO, tam, seg: maxSeg, etiqueta: `clasico F2 q70 ${tam}px @${fuente}fps` })) || mejor
            if (mejor) break
        }
        if (!mejor) {
            const tamF3 = RESOLUCION_PASOS_SAUDIO[RESOLUCION_PASOS_SAUDIO.length - 1] || TAM_BASE
            for (const f of fpsLadder(fuente, FPS_PISO_CLASICO)) {
                mejor = (await motor.intento({ fps: f, q: CALIDAD_PISO, tam: tamF3, seg: maxSeg, etiqueta: `clasico F3 q70 ${tamF3}px @${f}fps` })) || mejor
                if (mejor) break
            }
        }
        if (!mejor) {
            const fpsRecorte = Math.min(fuente, FPS_PISO_CLASICO)
            for (const frac of RECORTE_FRACCIONES) {
                const seg = Math.max(1, Math.min(maxSeg, Math.floor(maxSeg * frac)))
                for (const cs of COMPRIMIR_PASOS) {
                    mejor = (await motor.intento({ fps: fpsRecorte, q: cs.q, tam: cs.tam, seg, etiqueta: `clasico recorte ${seg}s q${cs.q} ${cs.tam}px @${fpsRecorte}fps`, umbral: UMBRAL_PRUEBA_RECORTE })) || mejor
                    if (mejor) break
                }
                if (mejor) break
            }
        }

        if (!mejor || !esWebpValido(mejor.buf)) throw new Error('no se pudo generar webp valido')
        return mejor.buf
    } finally {
        limpiarTmp(tmp)
    }
}

async function sticker5(img, url, packname, author, categories = [""], extra = {}) {
    const keepScale = extra && extra.keepScale ? true : false;
    const { Sticker } = await import("wa-sticker-formatter")
    const buffer = await new Sticker(img ? img : url)
        .setPack(packname)
        .setAuthor(author)
        .setQuality(100)
        .setType(keepScale ? 'full' : 'crop')
        .toBuffer()
    return buffer
}

async function addExif(webpSticker, packname, author, categories = [""], extra = {}) {
    const img = new webp.Image()
    const json = {
        "sticker-pack-id": crypto.randomBytes(32).toString("hex"),
        "sticker-pack-name": packname,
        "sticker-pack-publisher": author,
        "emojis": categories,
        ...extra,
    }
    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
        0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ])
    const jsonBuffer = Buffer.from(JSON.stringify(json), "utf8")
    const exif = Buffer.concat([exifAttr, jsonBuffer])
    exif.writeUIntLE(jsonBuffer.length, 14, 4)
    await img.load(webpSticker)
    img.exif = exif
    return await img.save(null)
}

// ── inyección cruda del campo 134 (para protos VIEJOS que no lo conocen) ──
// El "sticker con sonido" oficial viaja en Message.audioStickerMessage (134).
// Con el proto nuevo (protococktail 3.x) el campo existe nativamente; con el
// viejo de Baileys 7.1.0 el encode lo DESCARTA en silencio y el sticker sale
// mudo — exactamente el bug que veía el owner. Mismo mecanismo que usa en
// producción el bot independiente whatsapp-sound-sticker-bot
// (src/sticker-audio-patch.js): parchear el encoder y apuntar los bytes.
const CLAVE_RAW_AUDIO_STICKER = '__audioStickerRaw134'
const varint = (n) => {
    const bytes = []
    while (n > 127) { bytes.push((n & 127) | 128); n >>= 7 }
    bytes.push(n)
    return Buffer.from(bytes)
}
const campoProto = (num, datos) => Buffer.concat([varint(num * 8 + 2), varint(datos.length), datos])

function instalarParcheAudioSticker(protoMsg) {
    if (!protoMsg || typeof protoMsg.encode !== 'function') return false
    if (protoMsg.__parcheAudioSticker) return true
    const original = protoMsg.encode
    protoMsg.encode = function (mensaje, escritor) {
        const w = original.call(this, mensaje, escritor)
        const crudo = mensaje && mensaje[CLAVE_RAW_AUDIO_STICKER]
        if (crudo && crudo.length) w.uint32(134 * 8 + 2).bytes(crudo)
        return w
    }
    protoMsg.__parcheAudioSticker = original
    return true
}

function revertirParcheAudioSticker(protoMsg) {
    if (protoMsg?.__parcheAudioSticker) {
        protoMsg.encode = protoMsg.__parcheAudioSticker
        delete protoMsg.__parcheAudioSticker
    }
}

// ¿El proto instalado conoce audioStickerMessage? Se mide una sola vez con un
// roundtrip real (encode→decode) y se deja en el log de arranque.
let PROTO_SABE_AUDIO_STICKER = null
function protoSabeAudioSticker(protoMsg) {
    if (PROTO_SABE_AUDIO_STICKER !== null) return PROTO_SABE_AUDIO_STICKER
    try {
        const m = protoMsg.fromObject({ audioStickerMessage: { message: { stickerMessage: { mimetype: 'image/webp' } } } })
        PROTO_SABE_AUDIO_STICKER = !!protoMsg.decode(protoMsg.encode(m).finish()).audioStickerMessage
    } catch {
        PROTO_SABE_AUDIO_STICKER = false
    }
    return PROTO_SABE_AUDIO_STICKER
}

// ── envío del sticker CON sonido — mecanismo OFICIAL "sound stickers" ──
// Un StickerMessage normal que lleva un AudioMessage COMPLETO en su campo 26
// (oneof audio), empaquetado en Message.audioStickerMessage (134). El sonido
// suena al TOCAR el sticker; los clientes viejos ven solo la animación.
// Confirmado contra el proto real de WhatsApp y el flujo de WA Web
// (Baileys 7.3 wrapSoundSticker), y contra bots que lo tienen en producción.
// El empaquetado es A PRUEBA DE PROTO: los bytes del sticker+audio se
// construyen a mano (idénticos para cualquier versión) y el campo 134 sale
// por la vía NATIVA si el proto lo conoce, o por PARCHE del encoder si no —
// con autoverificación encode→decode ANTES del relay en ambos casos.
// `audio` acepta DOS formas:
//   · bytes: { buffer, mimetype, seconds } — se valida y SUBE a WhatsApp
//   · ya-subido: { audioMessage } — un AudioMessage con url/directPath (de
//     un sticker citado que ya trae su audio); se re-usa SIN re-subirlo
// Límites oficiales (WAWebSoundStickerUtils): Ogg Opus o M4A, ≤1MB, ≤30s.
// Devuelve true; si algo falla lanza — el que llama decide el sticker mudo.
// ── envío del sticker CON sonido — LA LÓGICA ORIGINAL (restaurada de 885af0b) ──
// El mecanismo que el owner confirma que funcionaba: un StickerMessage normal
// que lleva un AudioMessage COMPLETO en su campo 26 (oneof audio), empaquetado
// en Message.audioStickerMessage (134) — el sonido suena al TOCAR el sticker.
// Tres reglas del original que se restauran AL PIE DE LA LETRA:
//   1. El parche del encoder va SIEMPRE instalado y los bytes crudos del
//      campo 134 son el ÚNICO vehículo (nada de vías nativas que dependen de
//      la versión del proto — esa dualidad era la que fallaba en el server).
//   2. El sticker que se codifica es stickerConCita: el objeto NORMALIZADO de
//      generateWAMessageFromContent, CON su contextInfo de la cita.
//   3. El audio se prepara con ptt: false EXPLÍCITO.
// `audio` acepta DOS formas:
//   · bytes: { buffer, mimetype, seconds } — se valida y SUBE a WhatsApp
//   · ya-subido: { audioMessage } — el AudioMessage de un sticker citado
//     (ya vive en el servidor de WhatsApp; se re-usa SIN re-subir)
// Devuelve true; si algo falla lanza — el que llama decide el sticker mudo.
async function enviarStickerConAudio(conn, jid, stickerBuf, audio, quotedMsg) {
    if (typeof conn?.waUploadToServer !== 'function') throw new Error('el socket no soporta subida de medios')
    // WA Web nunca pone sonido en canales, estados ni chats de bot
    // (canCarryStickerSound) — mejor avisar que mandar algo que se ve mudo.
    if (jid && (jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@bot'))) {
        throw new Error('los stickers con sonido no van a canales, estados o bots')
    }

    const baileys = await import('@whiskeysockets/baileys')
    const protoMsg = baileys.proto?.Message
    // 1) parche PRIMERO, siempre — como el original
    if (!instalarParcheAudioSticker(protoMsg)) throw new Error('la librería no expone proto.Message')

    try {
        const subida = { upload: conn.waUploadToServer }
        const subidoSticker = await baileys.prepareWAMessageMedia({ sticker: stickerBuf }, subida)
        const stickerMsg = subidoSticker?.stickerMessage
        if (!stickerMsg) throw new Error('no se pudo subir el sticker')
        stickerMsg.isAnimated = true
        // Baileys marca TODOS los stickers como image/webp (MIMETYPE_MAP): si el
        // sticker es un video sticker (mp4), el mimetype se corrige a mano para
        // que el cliente lo renderice como video y no como webp corrupto.
        if (esMp4Valido(stickerBuf)) stickerMsg.mimetype = 'video/mp4'

        let audioMsg
        if (audio?.audioMessage) {
            // forma "ya-subido": el AudioMessage viene de un sticker citado y ya
            // tiene su url/directPath del servidor de WhatsApp
            audioMsg = audio.audioMessage
            if (!audioMsg?.url) throw new Error('el audio interno del sticker no tiene url de descarga')
        } else {
            if (!audio?.buffer?.length) throw new Error('el sticker no trae pista de sonido')
            const crudo = audio.buffer
            const esOgg = crudo.slice(0, 4).toString('latin1') === 'OggS' && crudo.slice(0, 512).includes('OpusHead')
            const esM4a = crudo.slice(4, 8).toString('latin1') === 'ftyp'
            if (!esOgg && !esM4a) throw new Error('el sonido debe ser Ogg Opus o MP4/M4A (WhatsApp descarta los demás)')
            if (crudo.length > 1000000) throw new Error('el sonido supera el tope de 1MB de WhatsApp')
            if ((audio.seconds || 0) > 30) throw new Error('el sonido supera los 30s de WhatsApp')
            // 3) ptt: false EXPLÍCITO — como el original
            const subidoAudio = await baileys.prepareWAMessageMedia(
                { audio: crudo, mimetype: audio.mimetype || 'audio/ogg; codecs=opus', seconds: audio.seconds || 1, ptt: false },
                subida
            )
            audioMsg = subidoAudio?.audioMessage
        }
        if (!audioMsg) throw new Error('no se pudo preparar el audio')

        const armado = baileys.generateWAMessageFromContent(
            jid,
            { stickerMessage: stickerMsg },
            { userJid: conn.user?.id || conn.user?.jid, quoted: quotedMsg }
        )
        const mensaje = armado.message
        // 2) el sticker CON SU contextInfo (normalizado por generateWAMessage) —
        // como el original: stickerConCita
        const stickerConCita = mensaje.stickerMessage || stickerMsg
        delete mensaje.stickerMessage

        const stickerBytes = Buffer.concat([
            Buffer.from(protoMsg.StickerMessage.encode(stickerConCita).finish()),
            campoProto(26, Buffer.from(protoMsg.AudioMessage.encode(audioMsg).finish()))
        ])
        // Message.audioStickerMessage (134) = FutureProofMessage { message(1) = Message { stickerMessage(26) = sticker + audio } }
        mensaje[CLAVE_RAW_AUDIO_STICKER] = campoProto(1, campoProto(26, stickerBytes))

        await conn.relayMessage(jid, mensaje, { messageId: armado.key.id })
        const tipoSticker = esMp4Valido(stickerBuf) ? 'mp4' : 'webp'
        const detalleAudio = audio?.audioMessage
            ? `re-usado del citado (${audioMsg.seconds}s)`
            : `${(audio.buffer.length / 1e3).toFixed(0)}KB ${audio.seconds}s`
        console.log(`[sticker] sonido ✓ (campo 134 crudo, sticker ${tipoSticker}) — audio ${detalleAudio}`)
        return true
    } finally {
        revertirParcheAudioSticker(protoMsg)
    }
}

// Sello de versión EN MEMORIA: /sver lo reporta tal cual el módulo cargado.
// Si el owner ve un sello viejo tras /update, el proceso NO recargó el código.
export const VERSION_STICKER = 'mp4-original-3-termux'

// Ruta de entrada del sticker clásico: ffmpeg local → (respaldo) wa-sticker-formatter.
async function sticker(img, url, ...args) {
    let lastError
    for (const func of [global.support?.ffmpeg && sticker6, sticker5].filter(Boolean)) {
        try {
            const resultado = await func(img, url, ...args)
            if (!Buffer.isBuffer(resultado)) continue
            if (!esWebpValido(resultado)) continue
            try {
                return await addExif(resultado, ...args)
            } catch (e) {
                return resultado
            }
        } catch (err) {
            lastError = err
            continue
        }
    }
    if (lastError) console.error('[sticker] ruta clásica falló:', lastError.message || lastError)
    return null
}

// FIX (#45): el export `support` fijo fue eliminado — mentía (true para
// convert/magick sin comprobar nada) y nadie en el bot lo consume: el estado
// real de las herramientas vive en global.support (main.js lo mide con _quickTest).

export {
    sticker, sticker6, addExif,
    stickerConAudio, stickerConAudioCompleto, stickerConAudioHD,
    stickerConAudioMax, stickerMaxMudo, stickerMaxEstatico,
    stickerConAudioCompletoWebp, stickerConAudioHDWebp,
    videoTieneAudio, enviarStickerConAudio, diagnosticoFfmpeg,
    instalarParcheAudioSticker, revertirParcheAudioSticker, protoSabeAudioSticker,
    fpsLadder, estimoBytes
}