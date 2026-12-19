import fs from 'fs'
var handler = m => m
handler.all = async function (m) {
    // FIX (#32): los globals ESTÁTICOS (rcanal*, idchannel, namechannel,
    // packsticker) se movieron a src/config.js — redefinirlos en CADA mensaje
    // re-creaba los objetos que otros plugins estaban usando. Aquí queda solo
    // lo que depende del mensaje (fecha, nombre, fkontak).

    // FIX (#32): `new Date(new Date + 3600000)` concatena un Date con un número
    // (string + número) → Invalid Date; el menú y los stickers mostraban la hora
    // mal. Fecha real respetando la zona horaria del bot (misma técnica de config.js).
    global.d = new Date(new Date().toLocaleString('en-US', { timeZone: global.timezone || 'America/Bogota' }))
    global.locale = 'es'
    global.fecha = d.toLocaleDateString('es', {day: 'numeric', month: 'numeric', year: 'numeric'})
    global.tiempo = d.toLocaleString('en-US', {hour: 'numeric', minute: 'numeric', second: 'numeric', hour12: true})
    global.nombre = m.pushName || 'Usuario'

    global.fkontak = {
        key: {
            participants: "0@s.whatsapp.net",
            remoteJid: "status@broadcast",
            fromMe: false,
            id: "Halo"
        },
        message: {
            contactMessage: {
                vcard: `BEGIN:VCARD\nVERSION:3.0\nN:Sy;Bot;;;\nFN:y\nitem1.TEL;waid=${m.sender.split('@')[0]}:${m.sender.split('@')[0]}\nitem1.X-ABLabel:Ponsel\nEND:VCARD`
            }
        },
        participant: "0@s.whatsapp.net"
    }
}
export default handler
