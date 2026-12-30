// /update · /fix · /actualizar · /up — UNIFICADO (antes había dos plugins que
// peleaban por /update). Combina: git stash pull pop con reinicio de pm2
// (de _update.js) + reporte detallado de archivos y detección de conflictos
// locales (de owner-update.js). Solo Real Owners.
import { exec, execSync } from 'child_process'

var handler = async (m, { conn, text, isROwner }) => {
    if (!isROwner) return

    try {
        await conn.reply(m.chat, `ꕤ Buscando actualizaciones...`, m)
        // FIX (árbol limpio): la cadena vieja 'git stash && git pull && git stash pop'
        // se caía SIEMPRE que no había cambios locales — git stash no crea nada
        // ("No local changes to save") y el pop moría con "No stash entries found",
        // o sea que el /update se reportaba como ERROR aunque el pull SÍ jaló bien.
        // git pull --autostash hace el mismo baile nativamente y le da igual si hay
        // o no cambios locales. Verificado en sandbox: limpio → exit 0, sucio →
        // fast-forward + el cambio local se restaura intacto.
        const stdout = execSync('git pull --autostash origin main', { stdio: 'pipe' }).toString().trim()

        if (stdout.includes('Already up to date')) {
            return conn.reply(m.chat, 'ꕤ El bot ya está en su versión más reciente.', m)
        }

        // FIX (trampa del autostash): si tus cambios locales chocan con lo que trajo
        // el pull, git sale con exit 0 PERO deja el working tree con marcadores de
        // conflicto (UU) y los cambios guardados en el stash — si no se detecta, el
        // bot acabaría reiniciando código a medio fusionar y no arranca. Detectado
        // y reportado ANTES de tocar pm2.
        const statusPost = execSync('git status --porcelain', { stdio: 'pipe' }).toString()
        const hayConflicto = stdout.includes('resulted in conflicts') || /^(UU|AA|DD|AU|UA|DU|UD)/m.test(statusPost)
        if (hayConflicto) {
            const conflictedFiles = statusPost.split('\n')
                .filter(line => line.trim() !== '')
                .filter(line => !line.match(/\.npm\/|\.cache\/|tmp\/|database\.json|sessions\/|npm-debug\.log/))
                .map(line => '*→ ' + line.slice(3) + '*')
                .filter(Boolean).join('\n')
            return conn.reply(m.chat, `\`⚠︎ Actualización a medias:\`\n\n> El código nuevo SÍ se descargó, pero tus cambios locales chocan con él y quedaron sin fusionar (siguen a salvo en el stash).\n\n${conflictedFiles || '*→ sin detalles'}\n\n> Resuélvelo a mano, o si prefieres soltar lo local: git checkout -- . y luego reinicia el bot.`, m)
        }

        // Reporte detallado: archivos cambiados y total
        const lines = stdout.split('\n')
        const files = lines
            .filter(line => line.includes('|') && !line.includes('files changed'))
            .map(line => `> ✰ ${line.split('|')[0].trim()}`)
            .join('\n')
        const stats = lines.find(line => line.includes('changed'))
        const changedCount = stats ? stats.match(/\d+/g)?.[0] || '0' : '0'

        await conn.reply(m.chat, `\`❏ Actualización\`\n──────────────────\n\n*ꕤ Lista de Archivos*\n${files || '> ✰ sin detalles de archivos'}\n\n*ꕤ Cambios Totales: ${changedCount}*\n\n> Reiniciando...`, m)
        // FIX (deps): si el pull trajo cambios en package.json / package-lock.json,
        // instalar dependencias ANTES de reiniciar — sin esto un update de proto
        // nuevo (p.ej. protococktail para los stickers con sonido) no llega al
        // servidor y el bot arranca con el proto viejo.
        if (/package(-lock)?\.json/.test(stdout)) {
            try {
                await conn.reply(m.chat, 'ꕤ El update trajo cambios de dependencias — instalando...', m)
                execSync('npm install --no-audit --no-fund', { stdio: 'pipe', timeout: 300000 })
            } catch (e) {
                console.error('npm install tras update:', e?.message || e)
                await conn.reply(m.chat, `⚠️ *No pude instalar las dependencias nuevas* (${String(e?.message || e).split('\n')[0] || 'error npm'}). El bot sigue con las actuales — los stickers con sonido usan un respaldo interno, pero revisa la consola.`, m)
            }
        }
        // FIX (#34): exec sin callback emitía un evento 'error' sin manejar cuando
        // pm2 no está (server sin pm2) → unhandledRejection. Con callback queda
        // registrado y solo loguea. Aviso HONESTO al chat: si pm2 no está, el código
        // nuevo quedó en disco pero el proceso vivo sigue con el viejo — hay que
        // reiniciar a mano, si no el dueño cree que ya está corriendo lo nuevo.
        exec('pm2 restart index', (err) => {
            if (err) {
                console.error('pm2 restart:', err.message)
                conn.reply(m.chat, 'ꕤ El código nuevo ya está en disco, pero no encontré pm2 para reiniciar solo — reinicia el bot a mano para que cargue.', m).catch(() => {})
            }
        })
    } catch (e) {
        try {
            const status = execSync('git status --porcelain')
            if (status.length > 0) {
                const conflictedFiles = status.toString().split('\n')
                    .filter(line => line.trim() !== '')
                    .map(line => {
                        if (line.match(/\.npm\/|\.cache\/|tmp\/|database\.json|sessions\/|npm-debug\.log/)) return null
                        return '*→ ' + line.slice(3) + '*'
                    }).filter(Boolean)

                if (conflictedFiles.length > 0) {
                    const errorMessage = `\`⚠︎ No se pudo realizar la actualización:\`\n\n> *Se han encontrado cambios locales en los archivos del bot que entran en conflicto.*\n\n${conflictedFiles.join('\n')}`
                    return conn.reply(m.chat, errorMessage, m)
                }
            }
        } catch (error) {
            console.error(error)
        }
        // FIX: era const y el += del mensaje de error crasheaba el propio catch
        // ("Assignment to constant variable") — así nunca llegaba el aviso real.
        // FIX (diagnóstico): incluir lo último que git dijo a stdout — con la cadena
        // vieja el dueño veía solo "No stash entries found" y nadie sabía si el pull
        // había jalado o no (eso va a stdout, que el err.message no muestra).
        let errorMessage2 = '⚠︎ Ocurrió un error inesperado al actualizar.'
        if (e.stdout && String(e.stdout).trim()) errorMessage2 += `\n> git respondió: ` + String(e.stdout).trim().split('\n').slice(-4).join(' | ')
        if (e.message) errorMessage2 += `\n⚠︎ Mensaje de error: ` + e.message
        return conn.reply(m.chat, errorMessage2, m)
    }
}

handler.help = ['update']
handler.tags = ['owner']
handler.command = ['update', 'fix', 'actualizar', 'up']
handler.rowner = true

export default handler
