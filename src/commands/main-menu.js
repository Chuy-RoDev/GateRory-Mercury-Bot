import fs from 'fs'

let handler = async (m, { conn, usedPrefix: _p, args, sender }) => {
  try {
    const username = m.pushName || conn.getName(sender) || sender.split('@')[0]

    let totalreg = Object.keys(global.db.data.users).length
    let totalCommands = Object.keys(global.plugins || {}).length

    const chatData = global.db.data.chats[m.chat] || {}
    const botnameLocal = chatData.botname || global.botname
    const currencyLocal = chatData.currency || global.currency
    const etiquetaLocal = global.etiqueta || 'Arlette-Xz'

    let menuImage
    // FIX (#43): esquema nuevo — la imagen vive en src/assets/ y la DB guarda
    // solo el nombre. Si queda un banner viejo en base64, se migra a archivo
    // en la primera consulta del menú y se saca de la DB.
    if (chatData.menuImageFile && fs.existsSync(`./src/assets/${chatData.menuImageFile}`)) {
      menuImage = fs.readFileSync(`./src/assets/${chatData.menuImageFile}`)
    } else if (chatData.menuImage) {
      try {
        const nombre = `menuimg-${m.chat.replace(/[^0-9]/g, '')}.jpg`
        fs.mkdirSync('./src/assets', { recursive: true })
        fs.writeFileSync(`./src/assets/${nombre}`, Buffer.from(chatData.menuImage, 'base64'))
        chatData.menuImageFile = nombre
        delete chatData.menuImage
        menuImage = fs.readFileSync(`./src/assets/${nombre}`)
      } catch { }
    }
    if (!menuImage) {
      const menuImages = ['menu.jpg', 'menu2.jpg', 'menu3.jpg', 'menu4.jpg', 'menu5.jpg', 'menu6.jpg', 'menu7.jpg']
      let existingImages = []
      for (let imgName of menuImages) {
        const imgPath = `./src/assets/${imgName}`
        if (fs.existsSync(imgPath)) existingImages.push(imgPath)
      }
      if (existingImages.length > 0) {
        const randomIndex = Math.floor(Math.random() * existingImages.length)
        menuImage = fs.readFileSync(existingImages[randomIndex])
      } else {
        menuImage = global.icono
      }
    }

    const menuHeader = `
「🖤」 ¡Hola! *${username}*, Soy *${botnameLocal}*
> Aquí tienes la lista de comandos.

╭┈ ↷
│❀ 𝗠𝗼𝗱𝗼 » Público
│ᰔ 𝗧𝗶𝗽𝗼 » ${(conn.user.jid == (global.conn?.user?.jid || conn.user.jid) ? 'Principal' : 'Sub-Bot')}
│❀ 𝗖𝗿𝗲𝗮𝗱𝗼𝗿𝗮 & 𝗠𝗼𝗱𝗲𝗮𝗱𝗼 » ${etiquetaLocal}
│⚘ 𝗣𝗿𝗲𝗳𝗶𝗷𝗼 » ${_p}
│✰ 𝗨𝘀𝘂𝗮𝗿𝗶𝗼𝘀 » ${totalreg.toLocaleString()}
│⚘ 𝗩𝗲𝗿𝘀𝗶𝗼𝗻 » ${vs}
│🜸 𝗕𝗮𝗶𝗹𝗲𝘆𝘀 » Multi Device
│💰 𝗠𝗼𝗻𝗲𝗱𝗮 » ${currencyLocal}
╰─────────────────
`.trim()

    const menus = {

      // ──────────────────────────────────────
      //  INFO
      // ──────────────────────────────────────
      info: `
\`˚.⋆ֹ  ꒰ I N F O - B O T ꒱ ㆍ₊⊹\`
> Comandos de 𝗜𝗻𝗳𝗼-𝗯𝗼𝘁.
> *${_p}help • ${_p}menu*
> ⚘ Ver el menú de comandos.
> *${_p}creditos • ${_p}credits*
> ⚘ Ver los créditos y agradecimientos del bot.
> *${_p}owner • ${_p}creador • ${_p}creator*
> ⚘ Ver el contacto del creador del bot.
> *${_p}p • ${_p}ping*
> ⚘ Ver la velocidad de respuesta del bot.
> *${_p}status*
> ⚘ Ver estado del sistema de alojamiento.
> *${_p}sug • ${_p}suggest*
> ⚘ Sugerir nuevas funciones al desarrollador.
> *${_p}report*
> ⚘ Reportar fallas o problemas del bot.
> *${_p}invite* + [enlace]
> ⚘ Invitar al bot a un grupo con un enlace de invitación.
> *${_p}ds • ${_p}fixmsg*
> ⚘ Eliminar archivos de sesión innecesarios.`,

      // ──────────────────────────────────────
      //  UTILIDADES
      // ──────────────────────────────────────
      utilidades: `
\`˚.⋆ֹ  ꒰ U T I L I D A D E S ꒱ ㆍ₊⊹\`
> Comandos de 𝗨𝘁𝗶𝗹𝗶𝗱𝗮𝗱𝗲𝘀.
> *${_p}calcular • ${_p}cal • ${_p}calc • ${_p}calculadora*
> ⚘ Calcular tipos de ecuaciones.
> *${_p}chatgpt • ${_p}ia • ${_p}gemini • ${_p}rory* + [consulta]
> ⚘ Hacer una consulta a la inteligencia artificial.
> *${_p}factos • ${_p}facto*
> ⚘ Tirar verdades absolutas.
> *${_p}fakewspp • ${_p}fakeiphone • ${_p}fakewhatsapp • ${_p}iphonefake*
> ⚘ Generar capturas de pantalla falsas de WhatsApp o iPhone.
> *${_p}fetch • ${_p}get* + [URL]
> ⚘ Obtener información de una URL.
> *${_p}gitclone* + [link de repo]
> ⚘ Descargar un repositorio de GitHub en ZIP.
> *${_p}getnum*
> ⚘ Obtener el número de un usuario.
> *${_p}google • ${_p}gweb • ${_p}websearch* + [busqueda]
> ⚘ Buscar cualquier cosa en Google.
> *${_p}ip* + [direccion IP]
> ⚘ Buscar información de una dirección IP.
> *${_p}letra • ${_p}style* + [canción]
> ⚘ Buscar la letra de una canción.
> *${_p}lid • ${_p}mylid*
> ⚘ Ver tu LID de WhatsApp (el ID interno de tu cuenta).
> *${_p}npm • ${_p}npmdl • ${_p}npmjs* + [paquete]
> ⚘ Descargar un paquete de npm.
> *${_p}onlycc • ${_p}cc • ${_p}control*
> ⚘ Comando restrictivo de control.
> *${_p}react • ${_p}reacciones • ${_p}r* + {citar mensaje}
> ⚘ Reaccionar a un mensaje con un emoji.
> *${_p}read • ${_p}readviewonce • ${_p}readvo*
> ⚘ Ver imágenes y videos viewonce.
> *${_p}speedtest • ${_p}stest*
> ⚘ Ver la velocidad de conexión del servidor.
> *${_p}ssweb • ${_p}ss* + [URL]
> ⚘ Tomar una captura de pantalla de una página web.
> *${_p}sticker • ${_p}s • ${_p}stiker*
> ⚘ Convertir una imagen/video a sticker (los videos con audio salen con sonido).
> *${_p}smax • ${_p}shd • ${_p}sfull • ${_p}saudio* + [video]
> ⚘ Stickers de video con audio: /smax calidad al tope (10s), /shd máxima calidad, /sfull 30s completos.
> *${_p}tenor • ${_p}tenorsearch* + [busqueda]
> ⚘ Buscar GIFs en Tenor.
> *${_p}toimg • ${_p}img • ${_p}jpg*
> ⚘ Convertir un sticker a imagen.
> *${_p}tourl • ${_p}catbox • ${_p}telegraph*
> ⚘ Convertir imagen/video en URL.
> *${_p}translate • ${_p}traducir • ${_p}trad* + [idioma] [texto]
> ⚘ Traducir palabras en otros idiomas.`,

      // ──────────────────────────────────────
      //  DIVERSIÓN
      // ──────────────────────────────────────
      diversion: `
\`˚.⋆ֹ  ꒰ D I V E R S I Ó N ꒱ ㆍ₊⊹\`
> Comandos para pasar el rato.
> *${_p}c4 • ${_p}conecta4* + <@mencion>
> ⚘ Conecta 4 — reta a alguien o juega contra el bot (mandas el número de columna).
> *${_p}ttt • ${_p}gato* + <@mencion>
> ⚘ Gato (tres en línea) — contra un amigo o el bot (mandas el número de casilla).
> *${_p}ahorcado • ${_p}hangman*
> ⚘ Adivina la palabra letra por letra — responde al tablero.
> *${_p}8ball • ${_p}pregunta* + [pregunta]
> ⚘ Pregunta a la bola mágica del destino.
> *${_p}adivinar • ${_p}guess* + <@usuario> [monto]
> ⚘ Duelo de adivinanzas contra otro usuario con apuesta.
> *${_p}compatibilidad • ${_p}ship • ${_p}shipear* + <@mencion>
> ⚘ Medir compatibilidad entre dos personas.
> *${_p}emo • ${_p}emometro • ${_p}darkmetro* + <@mencion>
> ⚘ Medir el porcentaje emo de alguien.
> *${_p}gay • ${_p}gei • ${_p}jotometro • ${_p}joto* + <@mencion>
> ⚘ Medidor de porcentaje gay.
> *${_p}hetero • ${_p}heterometro • ${_p}straight* + <@mencion>
> ⚘ Medir el porcentaje heterosexual de alguien.
> *${_p}impostor • ${_p}traidor* + <@mencion>
> ⚘ Descubrir quién es el impostor del grupo.
> *${_p}ppccpp • ${_p}ppcp • ${_p}sugerirlink*
> ⚘ Genera imágenes compartidas para parejas/amigos.
> *${_p}puta • ${_p}putometro • ${_p}puto* + <@mencion>
> ⚘ Medir el nivel de puta de alguien.
> *${_p}top10 • ${_p}top*
> ⚘ Ver el top 10 aleatorio de usuarios del grupo.`,

      // ──────────────────────────────────────
      //  DESCARGAS
      // ──────────────────────────────────────
      descargas: `
\`˚.⋆ֹ  ꒰ D E S C A R G A S ꒱ ㆍ₊⊹\`
> Comandos de 𝗗𝗲𝘀𝗰𝗮𝗿𝗴𝗮𝘀 para descargar archivos de varias fuentes.
> *${_p}applemusic* + [canción]
> ⚘ Descargar música de Apple Music.
> *${_p}facebook • ${_p}fb* + [Link]
> ⚘ Descargar un video de Facebook.
> *${_p}image • ${_p}imagen* + [busqueda]
> ⚘ Buscar y descargar imágenes de Google.
> *${_p}ig • ${_p}instagram* + [Link]
> ⚘ Descargar un reel de Instagram.
> *${_p}mediafire • ${_p}mf* + [Link]
> ⚘ Descargar un archivo de MediaFire.
> *${_p}mega • ${_p}mg* + [Link]
> ⚘ Descargar un archivo de MEGA.
> *${_p}modapk • ${_p}apk • ${_p}aptoide* + [busqueda]
> ⚘ Buscar y descargar APKs modificados.
> *${_p}pinterest • ${_p}pin* + [busqueda] / [Link]
> ⚘ Buscar y descargar imágenes de Pinterest.
> *${_p}play • ${_p}play2 • ${_p}ytmp3 • ${_p}ytmp4 • ${_p}mp3 • ${_p}mp4* + [canción] / [Link]
> ⚘ Descargar una canción o vídeo de YouTube.
> *${_p}spotify • ${_p}splay* + [canción] / [Link]
> ⚘ Descargar música de Spotify.
> *${_p}tiktok • ${_p}tt • ${_p}tiktoks • ${_p}tts* + [Link] / [busqueda]
> ⚘ Descargar un video de TikTok.
> *${_p}twitter • ${_p}x • ${_p}xdl* + [Link]
> ⚘ Descargar un video de Twitter/X.
> *${_p}ytsearch • ${_p}yts • ${_p}ytbuscar* + [busqueda]
> ⚘ Buscar videos de YouTube.`,

      // ──────────────────────────────────────
      //  GACHA
      // ──────────────────────────────────────
      gacha: `
\`˚.⋆ֹ  ꒰ G A C H A ꒱ ㆍ₊⊹\`
> Comandos de 𝗚𝗮𝗰𝗵𝗮 para reclamar y coleccionar personajes.
> *${_p}buycharacter • ${_p}buychar • ${_p}buyc* + [nombre]
> ⚘ Comprar un personaje en venta.
> *${_p}charimage • ${_p}cimage • ${_p}wimage* + [nombre]
> ⚘ Ver una imagen aleatoria de un personaje.
> *${_p}charinfo • ${_p}winfo • ${_p}waifuinfo* + [nombre]
> ⚘ Ver información de un personaje.
> *${_p}charvideo • ${_p}cvideo • ${_p}wvideo* + [nombre]
> ⚘ Ver un video aleatorio de un personaje.
> *${_p}claim • ${_p}c • ${_p}reclamar* + {citar personaje}
> ⚘ Reclamar un personaje.
> *${_p}deletewaifu • ${_p}delwaifu • ${_p}delchar* + [nombre]
> ⚘ Eliminar un personaje reclamado.
> *${_p}delfav • ${_p}deletefav* + [nombre]
> ⚘ Quitar tu personaje favorito.
> *${_p}favoritetop • ${_p}favtop • ${_p}wfav • ${_p}favboard*
> ⚘ Ver el top de personajes favoritos.
> *${_p}gachainfo • ${_p}ginfo • ${_p}infogacha*
> ⚘ Ver tu información de gacha.
> *${_p}giveallharem* + [@usuario]
> ⚘ Regalar todos tus personajes a otro usuario.
> *${_p}regalar* + [@usuario] [nombre]
> ⚘ Regalar un personaje a otro usuario.
> *${_p}harem • ${_p}waifus • ${_p}claims* + <@usuario>
> ⚘ Ver tus personajes reclamados.
> *${_p}haremshop • ${_p}tiendawaifus • ${_p}wshop* + <Pagina>
> ⚘ Ver los personajes en venta.
> *${_p}protegerwaifu • ${_p}proteger • ${_p}pw* + [nombre]
> ⚘ Proteger un personaje de robos por tiempo limitado.
> *${_p}removesale • ${_p}removerventa* + [precio] [nombre]
> ⚘ Eliminar un personaje en venta.
> *${_p}robwaifu • ${_p}robarwaifu* + [@usuario]
> ⚘ Robar un personaje a otro usuario.
> *${_p}rollwaifu • ${_p}rw • ${_p}ver*
> ⚘ Waifu o husbando aleatorio.
> *${_p}sell • ${_p}vender* + [precio] [nombre]
> ⚘ Poner un personaje a la venta.
> *${_p}serieinfo • ${_p}ainfo • ${_p}animeinfo* + [nombre]
> ⚘ Información de un anime.
> *${_p}serielist • ${_p}slist • ${_p}animelist*
> ⚘ Listar series del bot.
> *${_p}setfav* + [Personaje]
> ⚘ Establecer tu personaje favorito.
> *${_p}trade • ${_p}intercambiar* + [Tu personaje] : [Personaje 2]
> ⚘ Intercambiar un personaje con otro usuario.
> *${_p}vote • ${_p}votar* + [nombre]
> ⚘ Votar por un personaje para subir su valor.
> *${_p}waifusboard • ${_p}waifustop • ${_p}topwaifus • ${_p}wtop* + <número>
> ⚘ Ver el top de personajes con mayor valor.
> *${_p}ogw • ${_p}dar* + [nombre] [@usuario]
> ⚘ Inyectar personaje a un inventario (Solo Creador).`,

      // ──────────────────────────────────────
      //  BOTS
      // ──────────────────────────────────────
      bots: `
\`˚.⋆ֹ  ꒰ B O T S ꒱ ㆍ₊⊹\`
> Comandos para registrar y gestionar Bots.
> *${_p}bots • ${_p}botlist • ${_p}sockets • ${_p}socket*
> ⚘ Ver el número de bots activos.
> *${_p}botresetall • ${_p}resetbot*
> ⚘ Restablecer configuración del bot en el grupo.
> *${_p}infobot • ${_p}botinfo • ${_p}info*
> ⚘ Ver información del socket actual.
> *${_p}jadibot • ${_p}serbot • ${_p}subbot*
> ⚘ Convertir el bot en un Sub-Bot con QR o código.
> *${_p}join* + [Invitacion]
> ⚘ Unir al bot a un grupo.
> *${_p}leave • ${_p}salir*
> ⚘ Salir de un grupo.
> *${_p}logout*
> ⚘ Cerrar sesión del bot.
> *${_p}p • ${_p}ping*
> ⚘ Medir tiempo de respuesta.
> *${_p}qr • ${_p}code*
> ⚘ Crear un Sub-Bot con un código QR/Code.
> *${_p}reload*
> ⚘ Recargar los comandos del bot (Solo Creador).
> *${_p}self • ${_p}public*
> ⚘ Cambiar entre modo privado y público (Solo Creador).
> *${_p}setbotname • ${_p}botnombre* + [nombre]
> ⚘ Cambiar el nombre del bot en el menú (por grupo).
> *${_p}setbotpfp • ${_p}botpfp • ${_p}setbotfoto*
> ⚘ Cambiar la foto de perfil del bot en el menú (por grupo).
> *${_p}setcurrency • ${_p}setbotcoin • ${_p}setmoneda* + [nombre]
> ⚘ Cambiar el nombre de la moneda (por grupo).
> *${_p}setpfp • ${_p}setimage*
> ⚘ Cambiar la imagen de perfil real del bot.
> *${_p}setprimary* + [@bot]
> ⚘ Establecer un bot como primario del grupo.
> *${_p}setstatus • ${_p}setbio* + [estado]
> ⚘ Cambiar el estado del bot.
> *${_p}setusername • ${_p}setuser* + [nombre]
> ⚘ Cambiar el nombre de usuario del bot.
> *${_p}sver • ${_p}vers*
> ⚘ Ver qué versión del código corre el bot (diagnóstico de stickers).
> *${_p}status • ${_p}estado*
> ⚘ Ver estado del bot.`,

      // ──────────────────────────────────────
      //  ECONOMÍA
      // ──────────────────────────────────────
      economia: `
\`˚.⋆ֹ  ꒰ E C O N O M I A ꒱ ㆍ₊⊹\`
> Comandos de 𝗘𝗰𝗼𝗻𝗼𝗺𝗶𝗮 para ganar dinero.
> *${_p}aventura • ${_p}adventure*
> ⚘ Aventuras para ganar ${currencyLocal} y exp.
> *${_p}balance • ${_p}bal • ${_p}bank* + <usuario>
> ⚘ Ver cuántos ${currencyLocal} tienes.
> *${_p}casino • ${_p}apostar • ${_p}slot* + [cantidad]
> ⚘ Apostar ${currencyLocal} en el casino.
> *${_p}cazar • ${_p}hunt*
> ⚘ Cazar animales para ganar ${currencyLocal} y exp.
> *${_p}coinflip • ${_p}flip • ${_p}cf • ${_p}suerte* + [cantidad] <cara/cruz>
> ⚘ Apostar ${currencyLocal} en un cara o cruz.
> *${_p}cofre • ${_p}coffer*
> ⚘ Reclamar tu cofre diario.
> *${_p}crime • ${_p}crimen*
> ⚘ Ganar ${currencyLocal} rápido.
> *${_p}curar • ${_p}heal*
> ⚘ Curar salud para salir de aventuras.
> *${_p}daily • ${_p}diario*
> ⚘ Reclamar tu recompensa diaria.
> *${_p}deposit • ${_p}dep • ${_p}depositar* + [cantidad] / all
> ⚘ Depositar ${currencyLocal} en el banco.
> *${_p}economyboard • ${_p}eboard • ${_p}baltop* + <pagina>
> ⚘ Ver el ranking económico del grupo.
> *${_p}economyinfo • ${_p}infoeconomy • ${_p}einfo*
> ⚘ Ver tu información de economía.
> *${_p}fish • ${_p}pescar*
> ⚘ Ganar ${currencyLocal} y exp pescando.
> *${_p}givecoins • ${_p}pay • ${_p}coinsgive* + [usuario] [cantidad]
> ⚘ Dar ${currencyLocal} a un usuario.
> *${_p}mazmorra • ${_p}dungeon*
> ⚘ Explorar mazmorras para ganar ${currencyLocal} y exp.
> *${_p}miming • ${_p}minar • ${_p}mine*
> ⚘ Realizar trabajos de minería y ganar ${currencyLocal}.
> *${_p}monthly • ${_p}mensual*
> ⚘ Reclamar tu recompensa mensual.
> *${_p}roulette • ${_p}ruleta • ${_p}rt* + [red/black] [cantidad]
> ⚘ Apostar ${currencyLocal} en una ruleta.
> *${_p}slut • ${_p}prostituirse*
> ⚘ Ganar ${currencyLocal} prostituyéndote.
> *${_p}steal • ${_p}robar • ${_p}rob* + [@mencion]
> ⚘ Intentar robar ${currencyLocal} a un usuario.
> *${_p}w • ${_p}work • ${_p}trabajar • ${_p}chamba • ${_p}chambear*
> ⚘ Ganar ${currencyLocal} trabajando.
> *${_p}weekly • ${_p}semanal*
> ⚘ Reclamar tu recompensa semanal.
> *${_p}withdraw • ${_p}with • ${_p}retirar* + [cantidad] / all
> ⚘ Retirar ${currencyLocal} del banco.`,

      // ──────────────────────────────────────
      //  PERFIL
      // ──────────────────────────────────────
      perfil: `
\`˚.⋆ֹ  ꒰ P E R F I L ꒱ ㆍ₊⊹\`
> Comandos de 𝗣𝗲𝗿𝗳𝗶𝗹 para ver y configurar tu perfil.
> *${_p}adoptar • ${_p}adopt* + <@Mencion>
> ⚘ Adoptar a un usuario como hijo.
> *${_p}aceptar • ${_p}rechazar*
> ⚘ Responder a quien te quiere adoptar.
> *${_p}abandonar • ${_p}independizarse*
> ⚘ Abandonar a tu hijo o independizarte de tus padres.
> *${_p}marry* + <@Mencion>
> ⚘ Casarte con alguien.
> *${_p}delbirth*
> ⚘ Borrar tu fecha de cumpleaños.
> *${_p}deldescription • ${_p}deldesc*
> ⚘ Eliminar tu descripción.
> *${_p}delgenre*
> ⚘ Eliminar tu género.
> *${_p}divorce*
> ⚘ Divorciarte de tu pareja.
> *${_p}lboard • ${_p}lb • ${_p}topexp* + <Página>
> ⚘ Top de usuarios con más experiencia.
> *${_p}level • ${_p}lvl • ${_p}nivel • ${_p}levelup* + <@Mencion>
> ⚘ Ver tu nivel y experiencia actual.
> *${_p}pfp • ${_p}getpic* + <@Mencion>
> ⚘ Ver la foto de perfil de un usuario.
> *${_p}profile • ${_p}perfil* + <@Mencion>
> ⚘ Ver tu perfil.
> *${_p}setbirth* + [fecha]
> ⚘ Establecer tu fecha de cumpleaños.
> *${_p}setdescription • ${_p}setdesc* + [Descripcion]
> ⚘ Establecer tu descripción.
> *${_p}setgenre • ${_p}setgenero* + Hombre / Mujer
> ⚘ Establecer tu género.
> *${_p}hobby • ${_p}pasatiempo* + [categoría] [número]
> ⚘ Elegir tu pasatiempo por categoría — el personalizado cuesta 1M de monedas.
> *${_p}setpfp*
> ⚘ Cambiar tu foto de perfil del bot.
> *${_p}setprofile* + [cumpleaños/genero/descripcion] [valor]
> ⚘ Configurar tu perfil en un solo comando.
> *${_p}setmeta • ${_p}delmeta* + [pack/autor]
> ⚘ Configurar el pack y autor de los stickers (por grupo).
> *${_p}top10 • ${_p}top*
> ⚘ Ver el top 10 de usuarios del grupo.
> *${_p}vip • ${_p}premium • ${_p}prem*
> ⚘ Comprar premium con tus ${currencyLocal}.`,

      // ──────────────────────────────────────
      //  GRUPOS
      // ──────────────────────────────────────
      grupos: `
\`˚.⋆ֹ  ꒰ G R U P O S ꒱ ㆍ₊⊹\`
> Comandos para Administradores de grupos.
> *${_p}add • ${_p}añadir • ${_p}agregar* + {número}
> ⚘ Agregar un número al grupo.
> *${_p}addwarn • ${_p}warn • ${_p}advertencia* + <@usuario> [motivo]
> ⚘ Advertir a un usuario.
> *${_p}listadv*
> ⚘ Ver lista de usuarios advertidos.
> *${_p}antilink • ${_p}antienlace* + [enable/disable]
> ⚘ Activar/desactivar el antienlace.
> *${_p}antiraid* + [on [horas] / off / estado]
> ⚘ Protección anti-raid: vigila admins recién promovidos y castiga el abuso en cadena.
> *${_p}bot* + [enable/disable]
> ⚘ Activar/desactivar al bot.
> *${_p}close • ${_p}cerrar*
> ⚘ Cerrar el grupo (solo admins pueden escribir).
> *${_p}del • ${_p}delete* + {citar mensaje}
> ⚘ Eliminar un mensaje.
> *${_p}demote • ${_p}degradar* + <@usuario>
> ⚘ Descender a un usuario de administrador.
> *${_p}detect • ${_p}alertas* + [enable/disable]
> ⚘ Activar/desactivar alertas de promote/demote.
> *${_p}economy • ${_p}economia • ${_p}rpg* + [enable/disable]
> ⚘ Activar/desactivar los comandos de economía.
> *${_p}gacha* + [enable/disable]
> ⚘ Activar/desactivar los comandos de Gacha.
> *${_p}gp • ${_p}infogrupo*
> ⚘ Ver la información del grupo.
> *${_p}kick • ${_p}echar • ${_p}sacar • ${_p}ban* + <@usuario>
> ⚘ Expulsar a un usuario del grupo.
> *${_p}kicknum • ${_p}listnum • ${_p}listanum* + [prefijo]
> ⚘ Eliminar usuarios con prefijo de país.
> *${_p}modoadmin* + [enable/disable]
> ⚘ Activar/desactivar el modo admin del grupo.
> *${_p}mute* + <@usuario>
> ⚘ Silenciar a un usuario en el chat.
> *${_p}unmute • ${_p}desmute • ${_p}desmutear* + <@usuario>
> ⚘ Quitar el silencio a un usuario.
> *${_p}nsfw • ${_p}modohorny* + [enable/disable]
> ⚘ Activar/desactivar los comandos NSFW.
> *${_p}onlyadmin* + [enable/disable]
> ⚘ Solo admins pueden usar comandos.
> *${_p}open • ${_p}abrir*
> ⚘ Abrir el grupo para todos.
> *${_p}promote • ${_p}promover* + <@usuario>
> ⚘ Ascender a un usuario a administrador.
> *${_p}publicar • ${_p}publicargrupo • ${_p}publicargp*
> ⚘ Publicar el grupo en el listado de gruposwats.com.
> *${_p}ranking • ${_p}topmensajes • ${_p}topcount • ${_p}topmessages*
> ⚘ Ver los usuarios más activos del grupo.
> *${_p}restablecer • ${_p}revoke*
> ⚘ Restablecer el enlace del grupo.
> *${_p}setbye* + [texto]
> ⚘ Establecer mensaje de despedida personalizado.
> *${_p}setprefix • ${_p}prefix* + [prefijo]
> ⚘ Cambiar el prefijo del bot en el grupo.
> *${_p}setwelcome • ${_p}setgp* + [texto]
> ⚘ Establecer mensaje de bienvenida personalizado.
> *${_p}tag • ${_p}hidetag • ${_p}notify • ${_p}notificar* + [mensaje]
> ⚘ Mencionar a todos los usuarios del grupo.
> *${_p}tagall • ${_p}todos • ${_p}invocar*
> ⚘ Mencionar a todos con lista numerada.
> *${_p}testwelcome • ${_p}testbye*
> ⚘ Probar la bienvenida y la despedida del grupo.
> *${_p}unwarn • ${_p}delwarn* + <@usuario>
> ⚘ Quitar advertencias de un usuario.
> *${_p}welcome • ${_p}bienvenida* + [enable/disable]
> ⚘ Activar/desactivar la bienvenida y despedida.`,

      // ──────────────────────────────────────
      //  NSFW
      // ──────────────────────────────────────
      nsfw: `
\`˚.⋆ֹ  ꒰ N S F W ꒱ ㆍ₊⊹\`
> Comandos de contenido para adultos.
> *${_p}rule34 • ${_p}r34 • ${_p}rule* + [Tags]
> ⚘ Buscar imágenes en Rule34.
> *${_p}r34vid • ${_p}rule34vid • ${_p}rulevid* + [Tags]
> ⚘ Buscar videos en Rule34.
> *${_p}xvideos • ${_p}xvideosdl • ${_p}xvid • ${_p}xvsearch* + [Link] / [busqueda]
> ⚘ Buscar y descargar un video de Xvideos.
> *${_p}xnxx • ${_p}buscarxnxx* + [busqueda]
> ⚘ Buscar en XNXX y descargar con ${_p}xnxxdl <número>.
> *${_p}img • ${_p}gelbooru • ${_p}safebooru • ${_p}danbooru* + [tag]
> ⚘ Imágenes por tag (safebooru siempre es contenido seguro).
> *${_p}anal • ${_p}culiar* + <mencion>
> ⚘ Hacer un anal.
> *${_p}blowjob • ${_p}mamada • ${_p}bj* + <mencion>
> ⚘ Dar una mamada.
> *${_p}boobjob • ${_p}rusa* + <mencion>
> ⚘ Hacer una rusa.
> *${_p}bondage* + <mencion>
> ⚘ Atar con cuerdas a alguien.
> *${_p}bukkake* + <mencion>
> ⚘ Hacer un bukkake.
> *${_p}creampie* + <mencion>
> ⚘ Rellenar a alguien por dentro.
> *${_p}cum • ${_p}leche* + <mencion>
> ⚘ Venirse en alguien.
> *${_p}cummouth • ${_p}boca* + <mencion>
> ⚘ Acabar en la boca de alguien.
> *${_p}cumshot* + <mencion>
> ⚘ Darle un cumshot a alguien.
> *${_p}deepthroat* + <mencion>
> ⚘ Hacer un deepthroat.
> *${_p}ero*
> ⚘ Imagen ero aleatoria.
> *${_p}fap • ${_p}follar* + <mencion>
> ⚘ Hacerse una paja.
> *${_p}facesitting* + <mencion>
> ⚘ Sentarle la cara a alguien.
> *${_p}fingering • ${_p}dedos* + <mencion>
> ⚘ Meterle los dedos a alguien.
> *${_p}footjob • ${_p}pies* + <mencion>
> ⚘ Hacer una paja con los pies.
> *${_p}futanari* + <mencion>
> ⚘ Cosas especiales con una futanari.
> *${_p}fuck • ${_p}coger • ${_p}fuck2 • ${_p}sexo • ${_p}sex* + <mencion>
> ⚘ Follarte a alguien.
> *${_p}grabboobs • ${_p}agarrartetas* + <mencion>
> ⚘ Agarrar tetas.
> *${_p}grop • ${_p}manosear* + <mencion>
> ⚘ Manosear a alguien.
> *${_p}handjob • ${_p}pajazo* + <mencion>
> ⚘ Darle una paja a alguien.
> *${_p}lickass • ${_p}rimming* + <mencion>
> ⚘ Lamerle el trasero a alguien.
> *${_p}lickdick* + <mencion>
> ⚘ Lamerle la pinga a alguien.
> *${_p}lickpussy • ${_p}coño* + <mencion>
> ⚘ Lamer un coño.
> *${_p}nekonsfw • ${_p}nsfwneko*
> ⚘ Neko +18 aleatoria.
> *${_p}orgy • ${_p}orgia* + <mencion>
> ⚘ Armar una orgía.
> *${_p}pegging* + <mencion>
> ⚘ Hacerle pegging a alguien.
> *${_p}sixnine • ${_p}69* + <mencion>
> ⚘ Hacer un 69 con alguien.
> *${_p}squirting • ${_p}squirt* + <mencion>
> ⚘ Hacerle squirtear a alguien.
> *${_p}spank • ${_p}nalgada* + <mencion>
> ⚘ Dar una nalgada.
> *${_p}suckboobs • ${_p}chupartetas* + <mencion>
> ⚘ Chupar tetas.
> *${_p}thighjob • ${_p}muslos* + <mencion>
> ⚘ Hacer una paja entre los muslos.
> *${_p}undress • ${_p}encuerar* + <mencion>
> ⚘ Encuerar a alguien.
> *${_p}violar • ${_p}perra* + <mencion>
> ⚘ Violar a alguien.
> *${_p}waifunsfw • ${_p}nsfwwaifu*
> ⚘ Waifu +18 aleatoria.
> *${_p}yaoi* + <mencion>
> ⚘ Momento yaoi con alguien.
> *${_p}yuri • ${_p}tijeras • ${_p}lesbianas* + <mencion>
> ⚘ Hacer tijeras.`,

      // ──────────────────────────────────────
      //  ANIME
      // ──────────────────────────────────────
      anime: `
\`˚.⋆ֹ  ꒰ A N I M E ꒱ ㆍ₊⊹\`
> Comandos de reacciones e imágenes de anime.
> *${_p}angry* + <mencion>
> ⚘ Estar enojado.
> *${_p}autorw*
> ⚘ Activar/desactivar las nekos automáticas (solo bot principal).
> *${_p}bath*
> ⚘ Bañarse.
> *${_p}bite • ${_p}morder* + <mencion>
> ⚘ Morder a alguien.
> *${_p}blowkiss*
> ⚘ Mandar un beso al aire.
> *${_p}blush* + <mencion>
> ⚘ Sonrojarte.
> *${_p}bonk* + <mencion>
> ⚘ Dar un bonk en la cabeza.
> *${_p}bored • ${_p}aburrido*
> ⚘ Estar aburrido.
> *${_p}bully* + <mencion>
> ⚘ Molestar a alguien.
> *${_p}call*
> ⚘ Hacer una llamada.
> *${_p}clap*
> ⚘ Aplaudir.
> *${_p}coffee • ${_p}cafe*
> ⚘ Tomar café.
> *${_p}cold*
> ⚘ Tener frío.
> *${_p}comfort* + <mencion>
> ⚘ Consolar a alguien.
> *${_p}cringe* + <mencion>
> ⚘ Sentir vergüenza ajena.
> *${_p}cry* + <mencion>
> ⚘ Llorar por algo o alguien.
> *${_p}cuddle* + <mencion>
> ⚘ Acurrucarse.
> *${_p}curious*
> ⚘ Ser curioso.
> *${_p}dance* + <mencion>
> ⚘ Sacar los pasitos prohibidos.
> *${_p}dramatic • ${_p}drama*
> ⚘ Ser dramático.
> *${_p}draw*
> ⚘ Dibujar.
> *${_p}drunk*
> ⚘ Estar borracho.
> *${_p}eat • ${_p}comer*
> ⚘ Comer algo.
> *${_p}feliz*
> ⚘ Estar feliz.
> *${_p}gaming*
> ⚘ Jugar videojuegos.
> *${_p}handhold* + <mencion>
> ⚘ Tomarse de la mano.
> *${_p}happy* + <mencion>
> ⚘ Saltar de felicidad.
> *${_p}heat*
> ⚘ Tener calor.
> *${_p}highfive* + <mencion>
> ⚘ Chocar los cinco.
> *${_p}hug* + <mencion>
> ⚘ Dar un abrazo.
> *${_p}impregnate • ${_p}preg* + <mencion>
> ⚘ Embarazar a alguien.
> *${_p}infoanime* + [anime]
> ⚘ Buscar información de un anime o manga.
> *${_p}jump*
> ⚘ Saltar.
> *${_p}kill* + <mencion>
> ⚘ Matar a alguien (de mentis).
> *${_p}kiss • ${_p}beso • ${_p}muak* + <mencion>
> ⚘ Dar un beso.
> *${_p}kisscheek* + <mencion>
> ⚘ Dar un beso en la mejilla.
> *${_p}laugh*
> ⚘ Reírse a carcajadas.
> *${_p}lick* + <mencion>
> ⚘ Lamer a alguien.
> *${_p}love • ${_p}amor*
> ⚘ Enamorarse.
> *${_p}megumin*
> ⚘ Imagen de Megumin.
> *${_p}neko*
> ⚘ Imagen de una neko.
> *${_p}nom* + <mencion>
> ⚘ Dar mordiscos de cariño.
> *${_p}nope*
> ⚘ Decir que no.
> *${_p}pat* + <mencion>
> ⚘ Acariciar a alguien.
> *${_p}peek*
> ⚘ Espiar a alguien.
> *${_p}poke* + <mencion>
> ⚘ Picar a alguien.
> *${_p}pout*
> ⚘ Hacer pucheros.
> *${_p}punch* + <mencion>
> ⚘ Dar un puñetazo.
> *${_p}push* + <mencion>
> ⚘ Empujar a alguien.
> *${_p}run • ${_p}correr*
> ⚘ Correr.
> *${_p}sad • ${_p}triste*
> ⚘ Estar triste.
> *${_p}scared*
> ⚘ Estar asustado.
> *${_p}scream*
> ⚘ Gritar.
> *${_p}seduce* + <mencion>
> ⚘ Seducir a alguien.
> *${_p}shinobu*
> ⚘ Imagen de Shinobu.
> *${_p}shy • ${_p}timido*
> ⚘ Ser tímido.
> *${_p}sing*
> ⚘ Cantar.
> *${_p}sleep*
> ⚘ Dormir.
> *${_p}slap • ${_p}bofetada* + <mencion>
> ⚘ Dar una bofetada.
> *${_p}smile* + <mencion>
> ⚘ Sonreír con ternura.
> *${_p}smoke • ${_p}fumar*
> ⚘ Fumar.
> *${_p}smug* + <mencion>
> ⚘ Presumir con estilo.
> *${_p}snuggle* + <mencion>
> ⚘ Acurrucarse con cariño.
> *${_p}spit • ${_p}escupir* + <mencion>
> ⚘ Escupir a alguien.
> *${_p}stare*
> ⚘ Mirar fijamente.
> *${_p}step • ${_p}pisar* + <mencion>
> ⚘ Pisar a alguien.
> *${_p}tickle* + <mencion>
> ⚘ Hacer cosquillas.
> *${_p}think • ${_p}thinkhard*
> ⚘ Pensar.
> *${_p}trap*
> ⚘ Imagen de un trap.
> *${_p}trip*
> ⚘ Tropezar.
> *${_p}waifu*
> ⚘ Buscar una waifu aleatoria.
> *${_p}walk*
> ⚘ Caminar.
> *${_p}wave* + <mencion>
> ⚘ Saludar con la mano.
> *${_p}wink* + <mencion>
> ⚘ Guiñar el ojo.`,

      // ──────────────────────────────────────
      //  CRÉDITOS
      // ──────────────────────────────────────
      creditos: `
\`˚.⋆ֹ  ꒰ C R É D I T O S ꒱ ㆍ₊⊹\`
> Créditos y agradecimientos del bot.
> *${_p}creditos • ${_p}credits*
> ⚘ Ver los créditos del bot.`

    }

    const category = args[0]?.toLowerCase()
    let selectedMenu = menus[category]
    if (!selectedMenu) selectedMenu = Object.values(menus).join('\n\n')

    const txt = `${menuHeader}\n\n${selectedMenu}\n\n> ✐ Powered By Arlette Xz, Editado por Perez/Chuy\n>`

    conn.sendMessage(m.chat, {
      image: menuImage,
      caption: txt,
      contextInfo: {
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
          newsletterJid: '120363383020613271@newsletter',
          serverMessageId: '',
          newsletterName: '【 ✰ 】Rory - Mercury'
        }
      }
    }, { quoted: m })

  } catch (e) {
    conn.sendMessage(m.chat, { text: `✰ Error en el menú:\n${e}` }, { quoted: m })
  }
}

handler.help = ['menu']
handler.tags = ['main']
// FIX (#15): '' en la lista hacía que el menú completo respondiera a un mensaje
// que fuera solo el prefijo "/".
handler.command = ['menu', 'menú', 'help', 'comandos', 'commands']
handler.group = true
export default handler
