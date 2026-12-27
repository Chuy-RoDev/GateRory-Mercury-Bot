import ws from 'ws'

const handler = async (m, { conn, args, usedPrefix }) => {
  const ctxErr = (global.rcanalx || {})

  try {
    // FIX (sub-bot): dedupe por id de mensaje. En un grupo con sub-bot el MISMO
    // mensaje llega a TODOS los sockets. El primero que lo procesa asigna el
    // primary; si asigna a OTRO socket, ese otro re-evalúa el mismo mensaje ya
    // como "primary" y lo ejecuta OTRA VEZ → doble "Se ha establecido..." y doble
    // escritura (el bug clásico: "le da primary al sub y responden los dos").
    // Solo el PRIMER socket que ve el mensaje ejecuta; los demás no-op.
    const dedupeKey = m.key?.id ? `setprimary:${m.key.id}` : null
    if (dedupeKey) {
      if (!global.__dedupeSetprimary) global.__dedupeSetprimary = new Set()
      if (global.__dedupeSetprimary.has(dedupeKey)) return
      global.__dedupeSetprimary.add(dedupeKey)
      if (global.__dedupeSetprimary.size > 500) global.__dedupeSetprimary.clear()
    }

    if (!m.isGroup) return conn.reply(m.chat, 'ꕤ Este comando solo se puede usar en grupos.', m)

    const getDigits = (str) => {
      if (!str) return ''
      return String(str).replace(/[^0-9]/g, '')
    }

    // 1. Obtención de participantes y metadatos del grupo
    const meta = await conn.groupMetadata(m.chat).catch(() => null)
    const participants = meta?.participants || []
    
    // Resolver identificador del emisor (LID o JID normal)
    const senderRaw = m.sender || ''
    let senderDigits = getDigits(senderRaw)

    if (senderRaw.includes('@lid')) {
      const match = participants.find(p => p.lid === senderRaw || getDigits(p.lid) === senderDigits)
      if (match?.id) senderDigits = getDigits(match.id)
    }

    // Lista de Owners normalizada
    const ownerNumbers = (Array.isArray(global.owner) ? global.owner : [global.owner]).map(o => getDigits(o))
    
    // Verificación de rango de Administrador
    const isAdmin = participants.some(p => {
      const pId = getDigits(p.id)
      const pLid = getDigits(p.lid)
      const isUser = pId === senderDigits || pLid === senderDigits
      return isUser && (p.admin === 'admin' || p.admin === 'superadmin')
    }) || ownerNumbers.includes(senderDigits)

    if (!isAdmin) {
      return conn.reply(m.chat, 'ꕤ Solo los administradores del grupo pueden usar este comando.', m, ctxErr)
    }

    // 2. Extraer objetivo (mención, cita o argumento)
    let rawTarget = m.msg?.contextInfo?.mentionedJid?.[0] || (m.quoted ? m.quoted.sender : null) || args[0]
    if (!rawTarget && m.mentionedJid) {
      rawTarget = Array.isArray(m.mentionedJid) ? m.mentionedJid[0] : m.mentionedJid
    }

    if (!rawTarget) {
      return conn.reply(m.chat, `ꕤ Menciona, cita o escribe el número del Bot para configurarlo como principal.\n> Ejemplo: *${usedPrefix}setprimary @bot*`, m, ctxErr)
    }

    // FIX (LID): la mención o cita del objetivo puede llegar como @lid (los grupos
    // de WhatsApp viven en LID) y los dígitos del LID NO son los del número real —
    // abajo chocaba contra la lista de sockets activos (PN) y el comando moría con
    // "no corresponde a un Socket activo" SIN guardar nada. Se resuelve igual que
    // el sender de arriba: participantes (lid→id/phoneNumber), lidMap global, caché
    // del lidResolver y, de última, el socket activo cuyo .user.lid coincida.
    const resolverPnObjetivo = (raw) => {
      const digitos = getDigits(raw)
      if (!digitos || !String(raw).includes('@lid')) return digitos
      for (const p of participants) {
        const lidP = getDigits(p.lid) || (String(p.id || '').includes('@lid') ? getDigits(p.id) : '')
        if (lidP === digitos) {
          const pn = getDigits(p.phoneNumber) ||
            (String(p.id || '').includes('@s.whatsapp.net') ? getDigits(p.id) : '') ||
            getDigits(global.lidMap[p.lid || raw])
          if (pn) return pn
        }
      }
      const pnMap = getDigits(global.lidMap[raw])
      if (pnMap) return pnMap
      const cache = global.lidResolver?.getUserInfo?.(digitos)?.jid
      const pnCache = cache && !String(cache).includes('@lid') ? getDigits(cache) : ''
      if (pnCache) return pnCache
      return ''
    }

    const targetDigits = resolverPnObjetivo(rawTarget) || getDigits(rawTarget)
    if (!targetDigits) {
      return conn.reply(m.chat, `ꕤ No se pudo identificar el número del bot objetivo.`, m, ctxErr)
    }

    // 3. Recopilar Sockets activos (Bot Principal + Sub-Bots)
    const mainBotRaw = global.conn?.user?.id || global.conn?.user?.jid || conn.user?.id || conn.user?.jid || ''
    const mainBotDigits = getDigits(mainBotRaw)

    const activeSubDigits = new Set()
    // FIX (LID): el .user.lid de cada socket también es identidad válida — si el
    // objetivo llega por LID y no se pudo resolver a PN, igual se acepta si el LID
    // corresponde a un socket vivo; y para guardar el primaryBot SIEMPRE en PN se
    // mapea lid→PN de ese mismo socket.
    const lidAPn = new Map()
    if (Array.isArray(global.conns)) {
      for (const c of global.conns) {
        const isAlive = c?.sock?.ws?.socket?.readyState !== ws.CLOSED
        if (isAlive) {
          const possibleSources = [c?.jid, c?.subId, c?.sock?.user?.id, c?.sock?.user?.jid]
          for (const raw of possibleSources) {
            const d = getDigits(raw)
            if (d) activeSubDigits.add(d)
          }
          const lidD = getDigits(c?.sock?.user?.lid)
          if (lidD) {
            const pn = getDigits(c?.jid) || getDigits(c?.subId) || getDigits(c?.sock?.user?.id)
            if (pn) lidAPn.set(lidD, pn)
          }
        }
      }
    }
    const mainLidDigits = getDigits(global.conn?.user?.lid)
    if (mainLidDigits && mainBotDigits) lidAPn.set(mainLidDigits, mainBotDigits)

    const allActiveDigits = Array.from(new Set([mainBotDigits, ...activeSubDigits]))

    // 4. Validación de Socket activo — contra PN y LID del socket
    const esLidSinResolver = String(rawTarget).includes('@lid') && !lidAPn.get(targetDigits) && !allActiveDigits.includes(targetDigits)
    if (!allActiveDigits.includes(targetDigits) && !lidAPn.has(targetDigits)) {
      return conn.reply(m.chat, esLidSinResolver
        ? `ꕤ El @${targetDigits} es un LID y no pude resolverlo a ningún Socket activo. Escribe el número directo.\n> Ejemplo: *${usedPrefix}setprimary 5215512345678*`
        : `ꕤ El número @${targetDigits} no corresponde a un Socket activo en este momento.`, m, { mentions: [`${targetDigits}@s.whatsapp.net`] })
    }

    // El primaryBot se guarda SIEMPRE en PN: si el match fue por LID, se usa el PN de ese socket
    const digitsParaGuardar = lidAPn.get(targetDigits) || targetDigits
    const targetFullJid = `${digitsParaGuardar}@s.whatsapp.net`
    const chat = global.db.data.chats[m.chat] || (global.db.data.chats[m.chat] = {})

    if (chat.primaryBot === targetFullJid) {
      return conn.reply(m.chat, `ꕤ El bot @${digitsParaGuardar} ya es el principal en este grupo.`, m, { mentions: [targetFullJid] })
    }

chat.primaryBot = targetFullJid

// FIX: aquí se sobreescribía sock.customPrefix con el prefijo del grupo ('/' o ':').
// Al perder la primacía más tarde, el subbot quedaba con un customPrefix genérico que
// pisaba su prefijo propio (inicial del nombre). La primacía ya la resuelve
// chat.primaryBot dentro del handler, así que no hace falta tocar customPrefix.

await conn.reply(m.chat, `ꕤ Listo. Se ha establecido a @${digitsParaGuardar} como Bot primario.\n> Todos los comandos serán respondidos por este Socket.`, m, { mentions: [targetFullJid] })
  } catch (e) {
    conn.reply(m.chat, `ꕤ Error: ${e.message}`, m)
  }
}

handler.help = ['setprimary']
handler.tags = ['grupo']
handler.command = ['setprimary']
handler.group = true

export default handler     