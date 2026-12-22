// /sver · /vers — diagnóstico del sistema de stickers con sonido: qué código
// está CORRIENDO de verdad (no el del disco), si el archivo cambió después de
// que el proceso arrancó (código viejo en memoria tras /update sin reinicio),
// versión de baileys, protococktail, si el proto conoce el campo 134 y si
// ffmpeg responde. Así el owner ve desde el chat si el server cargó el código
// nuevo sin abrir consola.
import fs from 'fs'
import { execSync } from 'child_process'
import { protoSabeAudioSticker, VERSION_STICKER, diagnosticoFfmpeg } from '../../lib/sticker.js'

let handler = async (m, { conn }) => {
    try {
        let git = '?'
        try { git = execSync('git rev-parse --short HEAD', { timeout: 5000 }).toString().trim() } catch { }

        // ¿el código en memoria está desactualizado? Si lib/sticker.js cambió
        // DESPUÉS de que el proceso arrancó, lo que corre NO es el código nuevo —
        // la causa clásica del "da lo mismo" tras /update (reinicio que no ocurre).
        let desactualizado = false
        try {
            const inicio = Date.now() - process.uptime() * 1000
            const mtimeLib = fs.statSync('./lib/sticker.js').mtimeMs
            desactualizado = mtimeLib > inicio + 5000 // margen de 5s por el pull
        } catch { }

        let baileysV = '?'
        try { baileysV = JSON.parse(fs.readFileSync('./node_modules/@whiskeysockets/baileys/package.json', 'utf8')).version } catch { }

        let pc = 'no instalado'
        try { pc = JSON.parse(fs.readFileSync('./node_modules/protococktail/package.json', 'utf8')).version } catch { }

        let proto134 = '?'
        try {
            const baileys = await import('@whiskeysockets/baileys')
            proto134 = protoSabeAudioSticker(baileys.proto?.Message) ? 'SÍ conoce el campo 134' : 'NO lo conoce (el envío usa el parche del encoder)'
        } catch { }

        const diag = diagnosticoFfmpeg()
        const ffmpeg = diag?.ffmpeg ? `✅ ${diag.version || 'responde'}` : '❌ NO responde — instala ffmpeg (*pkg install ffmpeg* / *sudo apt install ffmpeg*)'

        return conn.reply(m.chat, `\`❏ Diagnóstico stickers con sonido\`\n──────────────────\n> ✰ Código CORRIENDO: *v${VERSION_STICKER}*\n> ✰ Último commit en disco: \`${git}\`\n> ✰ Código actualizado en memoria: ${desactualizado ? '⚠️ *NO — lib/sticker.js cambió DESPUÉS del arranque: reinicia el bot (pm2 restart o node index.js) para cargarlo*' : '✅ sí'}\n> ✰ Baileys: *${baileysV}*\n> ✰ protococktail: *${pc}*\n> ✰ Proto campo 134: ${proto134}\n> ✰ ffmpeg: ${ffmpeg}`, m)
    } catch (e) {
        return conn.reply(m.chat, `⚠︎ ${e.message}`, m)
    }
}

handler.help = ['sver', 'vers']
handler.tags = ['tools']
handler.command = ['sver', 'vers']
handler.register = true

export default handler
