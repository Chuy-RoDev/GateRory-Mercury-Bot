import ws from 'ws'

const handler = async (m, { conn, args, usedPrefix }) => {
  const ctxErr = (global.rcanalx || {})

  try {
    // FIX (sub-bot): dedupe por id de mensaje. En un grupo con sub-bot el MISMO
    // mensaje llega a TODOS los sockets — y ahora que /setprimary está EXENTO
    // del gate de primacía (para que el dueño pueda revertir aunque el sub
    // esté caído), TODOS los sockets vivos lo ven. Solo el PRIMERO que lo
    // procesa ejecuta; los demás no-op. Así no hay doble "Se ha establecido...".
    const dedupeKey = m.key?.id ? `setprimary:${m.key.id}` : null
    if (dedupeKey) {
      if (!global.__dedupeSetprimary) global.__dedupeSetprimary = new Set()
      if (global.__dedupeSetprimary.has(dedupeKey)) return
      global.__dedupeSetprimary.add(dedupeKey)
      if (global.__dedupeSetprimary.size > 500) global.__dedupeSetprimary.clear()
    }

    if (!m.isGroup) return conn.reply(m.chat, 'ꕤ Este comando solo se puede usar en grupos.', m)

    // FIX (bug del dueño): los jids de Baileys traen sufijo de dispositivo
    // ("52155...:5@s.whatsapp.net") — el getDigits viejo NO separaba ':' y
    // armaba "52155...5" (15-16 dígitos). El número del principal JAMÁS
    // matcheaba y revertir moría en "no corresponde a un Socket activo".
    // Ahora se separa ':' ANTES de quedarse con los dígitos.
    const getDigits = (str) => {
      if (!str) return ''
      const s = Array.isArray(str) ? String(str[0]) : String(str)
      return s.split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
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

    // 2. Extraer objetivo — palabra clave, mención (async), cita o argumento.
    // FIX (bug del dueño): "/setprimary principal" ahora revierte sin mención
    // — aunque el sub-bot esté caído o ya no exista, el principal siempre
    // puede reclamarse. m.mentionedJid es un getter ASYNC: se espera bien.
    const primera = String(args?.[0] || '').toLowerCase().replace(/[^a-z]/g, '')
    const esRevert = /^(principal|primario|main|reset|normal|revertir|revert)$/.test(primera)

    let rawTarget = null
    if (esRevert) {
      rawTarget = global.conn?.user?.id || global.conn?.user?.jid || conn.user?.id || conn.user?.jid || null
    }
    if (!rawTarget) {
      let mencion = []
      try {
        const res = await m.mentionedJid
        if (Array.isArray(res)) mencion = res.filter(Boolean)
      } catch { }
      rawTarget = mencion[0] ||
        m.msg?.contextInfo?.mentionedJid?.[0] ||
        (m.quoted ? m.quoted.sender : null) ||
        (esRevert ? null : args[0]) || null
    }

    if (!rawTarget) {
      return conn.reply(m.chat, `ꕤ Menciona, cita o escribe el número del Bot para configurarlo como principal.\n> Ejemplo: *${usedPrefix}setprimary @bot*\n> Volver al de fábrica: *${usedPrefix}setprimary principal*`, m, ctxErr)
    }

    // FIX (LID): la mención o cita del objetivo puede llegar como @lid (los grupos
    // de WhatsApp viven en LID) y los dígitos del LID NO son los del número real.
    // Se resuelve: participantes (lid→id/phoneNumber), lidMap global, caché del
    // lidResolver y, de última, el socket activo cuyo .user.lid coincida.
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

    // 3. El principal de fábrica: TODOS sus formatos (id con :device, jid, lid).
    // Se acepta SIEMPRE — vive en este mismo proceso y es el fallback natural
    // del dueño ("revertir aunque el sub-bot esté caído o ya no exista").
    const mainDigitos = new Set()
    const fuentesMain = [
      global.conn?.user?.id, global.conn?.user?.jid, global.conn?.user?.lid,
      conn.user?.id, conn.user?.jid, conn.user?.lid
    ]
    for (const v of fuentesMain) {
      const d = getDigits(v)
      if (d) mainDigitos.add(d)
    }
    const esObjetivoPrincipal = mainDigitos.has(targetDigits)

    // 4. Sub-bots activos: PN y LID de cada socket vivo de verdad
    const activeSubDigits = new Set()
    const lidAPn = new Map()
    if (Array.isArray(global.conns)) {
      for (const c of global.conns) {
        const rs = c?.sock?.ws?.socket?.readyState ?? c?.sock?.ws?.readyState
        const isAlive = rs === undefined ? true : (rs === ws.OPEN || rs === ws.CONNECTING)
        if (c?.sock && isAlive) {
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

    // 5. Validación de Socket activo — el principal SIEMPRE pasa; los subs
    //    tienen que estar conectados de verdad.
    if (!esObjetivoPrincipal && !activeSubDigits.has(targetDigits) && !lidAPn.has(targetDigits)) {
      const esLidSinResolver = String(rawTarget).includes('@lid')
      return conn.reply(m.chat, esLidSinResolver
        ? `ꕤ El @${targetDigits} es un LID y no pude resolverlo a ningún Socket activo. Escribe el número directo o usa *${usedPrefix}setprimary principal*.\n> Ejemplo: *${usedPrefix}setprimary 5215512345678*`
        : `ꕤ El número @${targetDigits} no corresponde a un Socket activo en este momento.\n> Para volver al bot de fábrica: *${usedPrefix}setprimary principal*`, m, { mentions: [`${targetDigits}@s.whatsapp.net`] })
    }

    // El primaryBot se guarda SIEMPRE en PN: si el match fue por LID, se usa el
    // PN de ese socket. Para el principal se prefiere su id/jid (formato PN).
    const digitsParaGuardar = esObjetivoPrincipal
      ? (getDigits(global.conn?.user?.id) || getDigits(global.conn?.user?.jid) || getDigits(conn.user?.id) || targetDigits)
      : (lidAPn.get(targetDigits) || targetDigits)
    const targetFullJid = `${digitsParaGuardar}@s.whatsapp.net`
    const chat = global.db.data.chats[m.chat] || (global.db.data.chats[m.chat] = {})

    if (chat.primaryBot === targetFullJid && !esRevert) {
      return conn.reply(m.chat, `ꕤ El bot @${digitsParaGuardar} ya es el principal en este grupo.`, m, { mentions: [targetFullJid] })
    }

    chat.primaryBot = targetFullJid

    await conn.reply(m.chat, esObjetivoPrincipal
      ? `ꕤ Listo. El *principal* vuelve a mandar en este grupo.\n> Todos los comandos los responde el bot de fábrica.`
      : `ꕤ Listo. Se ha establecido a @${digitsParaGuardar} como Bot primario.\n> Todos los comandos serán respondidos por este Socket.`, m, { mentions: [targetFullJid] })
  } catch (e) {
    conn.reply(m.chat, `ꕤ Error: ${e.message}`, m)
  }
}

handler.help = ['setprimary']
handler.tags = ['grupo']
handler.command = ['setprimary']
handler.group = true

export default handler
