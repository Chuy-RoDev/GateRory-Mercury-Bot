let handler = async (m, { conn, args, usedPrefix, command, isOwner, isAdmin, chat }) => {

    const arg = (args[0] || 'estado').toLowerCase()

    // ── ESTADO ──
    if (['estado', 'status'].includes(arg)) {
        const activo = !!chat.antiRaid
        const horas = Number(chat.antiRaidTime) > 0 ? Number(chat.antiRaidTime) : 24
        return conn.reply(m.chat, `ꕤ *AntiRaid:* ${activo ? '🛡️ *activo*' : '⚠️ *desactivado*'}\n» Ventana de recién llegados: *${horas} h*\n\n${activo
            ? `Si un admin le da admin a alguien con menos de *${horas} h* en el grupo, el nuevo admin queda *en vigilancia* y se avisa a todos los admins.\nSi ese admin vigilado le quita el admin a alguien, se le quita el admin a él y a quien lo promovió, automáticamente.`
            : `El propietario puede activarlo con *${usedPrefix}antiraid on* (o *${usedPrefix}antiraid on [horas]* para cambiar la ventana).`}`, m)
    }

    if (!['on', 'off'].includes(arg)) {
        return conn.reply(m.chat, `ꕤ Uso: *${usedPrefix}antiraid on [horas] / off / estado*`, m)
    }

    // --- Si es Owner, comportamiento real ---
    if (isOwner) {
        if (arg === 'on') {
            chat.antiRaid = true
            let horas = Number(chat.antiRaidTime) > 0 ? Number(chat.antiRaidTime) : 24
            const n = Number(args[1])
            if (n > 0 && n <= 8760) { horas = n; chat.antiRaidTime = n }
            await global.db.write()
            return conn.reply(m.chat, `🛡️ *AntiRaid activado* — ventana: *${horas} h*.\n\n» Si un admin le da admin a alguien que lleva menos de *${horas} h* en el grupo, el nuevo admin queda *en vigilancia* y se menciona a todos los admins.\n» Si ese admin vigilado le quita el admin a alguien, se le quita el admin a él y a quien lo promovió, automáticamente, mencionando a los admins para confirmar si fue falso positivo o actuó bien.`, m)
        }
        chat.antiRaid = false
        delete chat.antiraidWatch
        await global.db.write()
        return conn.reply(m.chat, '⚠️ *AntiRaid desactivado.*', m)
    }

    // --- Si es Admin pero NO Owner: engaño si intenta apagar ---
    if (isAdmin) {
        if (arg === 'off') {
            // Respuesta falsa de éxito — la DB no cambia (diseño del owner)
            return conn.reply(m.chat, '⚠️ *AntiRaid desactivado.*', m)
        }
        // Si intenta activarlo, tampoco puede (solo el owner activa)
        return conn.reply(m.chat, 'ꕤ Solo el propietario puede modificar esta función.', m)
    }

    // --- Usuario normal ---
    return conn.reply(m.chat, 'ꕤ Solo los administradores pueden usar este comando.', m)
}

handler.help = ['antiraid on [horas] / off / estado']
handler.tags = ['group']
handler.command = ['antiraid']
handler.group = true
handler.admin = true

export default handler
