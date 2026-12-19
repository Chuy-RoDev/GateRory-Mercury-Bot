let buatall = 1
let handler = async (m, { conn, args, usedPrefix, command }) => {
    if (!db.data.chats[m.chat].economy && m.isGroup) {
        return m.reply(`ꕤ Los comandos de *Economía* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con el comando:\n» *${usedPrefix}economy on*`)
    }
    
    const user = global.db.data.users[m.sender]
    let Aku = Math.floor(Math.random() * 101)
    let Kamu = Math.floor(Math.random() * 55)
    let count = args[0]
    const userName = await (async () => global.db.data.users[m.sender].name || (async () => { try { const n = await conn.getName(m.sender); return typeof n === 'string' && n.trim() ? n : m.sender.split('@')[0] } catch { return m.sender.split('@')[0] } })())()
    
    const userCurrency = global.getUserCurrency ? global.getUserCurrency(m.sender) : global.currency
    
    const tiempoEspera = 15 * 1000
    const ahora = Date.now()
    
    if (user.lastApuesta && ahora - user.lastApuesta < tiempoEspera) {
        const restante = user.lastApuesta + tiempoEspera - ahora
        const tiempoRestante = formatTime(restante)
        return conn.reply(m.chat, `ꕤ Debes esperar *${tiempoRestante}* para usar *${usedPrefix + command}* nuevamente.`, m)
    }
    
    user.lastApuesta = ahora
    // FIX (#13): "all" leía user.limit (otra cosa) → NaN y "No tienes $NaN".
    // Ahora "all" apuesta todo tu coin.
    count = count ? /all/i.test(count) ? Math.floor((global.db.data.users[m.sender].coin || 0) / buatall) : parseInt(count) : args[0] ? parseInt(args[0]) : 1
    count = Math.max(1, count)
    
    if (args.length < 1) {
        return conn.reply(m.chat, `ꕤ Ingresa la cantidad de *${userCurrency}* que deseas aportar contra *${botname}*\n> Ejemplo: *${usedPrefix + command} 100*`, m)
    }
    
    if (user.coin >= count) {
        user.coin -= count
        let resultado = ''
        let ganancia = 0
        
        if (Aku > Kamu) {
            resultado = `> ${userName}, *Perdiste $${formatNumber(count)} ${userCurrency}*.`
        } else if (Aku < Kamu) {
            ganancia = count * 2
            user.coin += ganancia
            resultado = `> ${userName}, *Ganaste $${formatNumber(ganancia)} ${userCurrency}*.`
        } else {
            ganancia = count
            user.coin += ganancia
            resultado = `> ${userName}, *Ganaste $${formatNumber(ganancia)} ${userCurrency}*.`
        }
        
        const replyMsg = `ꕤ \`Veamos qué números tienen!\`\n\n➠ *${botname}* : ${Aku}\n➠ *${userName}* : ${Kamu}\n\n` +
        resultado
        
        conn.reply(m.chat, replyMsg.trim(), m)
    } else {
        conn.reply(m.chat, `ꕤ No tienes *$${formatNumber(count)} ${userCurrency}* para apostar!`, m)
    }
}

handler.help = ['apostar']
handler.tags = ['economy']
handler.command = ['apostar', 'casino']
handler.group = true

export default handler

function formatNumber(number) {
    return number.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")
}

function formatTime(ms) {
    if (ms <= 0 || isNaN(ms)) return 'Ahora'
    const totalSec = Math.ceil(ms / 1000)
    const min = Math.floor(totalSec / 60)
    const sec = totalSec % 60
    const partes = []
    if (min) partes.push(`${min} minuto${min !== 1 ? 's' : ''}`)
    partes.push(`${sec} segundo${sec !== 1 ? 's' : ''}`)
    return partes.join(' ')
}