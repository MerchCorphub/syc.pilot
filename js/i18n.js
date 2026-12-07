// My Banana shopper app: English / Spanish.
// The app is written in English. In Spanish mode every piece of text on screen is looked up here and replaced,
// including text the app adds later. Nothing is sent to an outside translation service.
// Text from the database (survey questions, brand tips) is translated when it is listed here; otherwise it stays as written.

const ES = {
  // shared
  'My Banana': 'My Banana', 'Pilot': 'Piloto', 'Back': 'Atrás', 'Home': 'Inicio', 'Continue': 'Continuar', 'Done': 'Listo',
  'Yes': 'Sí', 'No': 'No', 'Store': 'Tienda', 'Today': 'Hoy', 'Tomorrow': 'Mañana', 'Loading…': 'Cargando…',
  'Patent Pending · U.S. App. No. 19/836,387': 'Patente en trámite · Solicitud EE. UU. n.º 19/836,387',
  'Sponsored': 'Patrocinado', 'Learn More': 'Más información', 'Thank you': 'Gracias',
  // Ask MyBanana
  'Ask MyBanana': 'Pregúntale a MyBanana', 'Help choosing, storing and enjoying your bananas': 'Ayuda para elegir, guardar y disfrutar tus plátanos',
  'Help choosing, storing, and enjoying your bananas.': 'Ayuda para elegir, guardar y disfrutar tus plátanos.', 'Questions about these bananas?': '¿Preguntas sobre estos plátanos?',
  "Ask MyBanana is an AI assistant. It answers from My Banana's approved banana guide and can make mistakes. It can't judge whether fruit is safe to eat.":
    'Pregúntale a MyBanana es un asistente de IA. Responde con la guía aprobada de My Banana y puede equivocarse. No puede juzgar si la fruta es segura para comer.',
  'Hi! What would you like help with today?': '¡Hola! ¿Con qué te ayudo hoy?', 'Help me choose': 'Ayúdame a elegir', 'How should I store them?': '¿Cómo los guardo?',
  'What can I make?': '¿Qué puedo preparar?', 'Report a banana issue': 'Reportar un problema', 'When do you plan to eat them?': '¿Cuándo piensas comerlos?',
  'Today': 'Hoy', 'Next few days': 'Los próximos días', 'Later this week': 'Más adelante esta semana', 'How will you use them?': '¿Cómo los vas a usar?',
  'Eat fresh': 'Comer frescos', 'Lunches': 'Almuerzos', 'Smoothies': 'Batidos', 'Baking': 'Hornear', 'Do you like them firmer, or softer and sweeter?': '¿Los prefieres más firmes, o más suaves y dulces?',
  'Firmer': 'Más firmes', 'Softer and sweeter': 'Más suaves y dulces', 'We suggest': 'Te sugerimos', 'View this stage': 'Ver esta etapa', 'Was this helpful? ': '¿Te sirvió? ',
  'Yes': 'Sí', 'No': 'No', 'What stage are your bananas?': '¿En qué etapa están tus plátanos?', 'Not sure: scan them': 'No sé: escanéalos', 'Type a question': 'Escribe una pregunta', 'Send': 'Enviar',
  'Review my report': 'Revisar mi reporte', 'Please check your report': 'Revisa tu reporte', 'Confirm and send': 'Confirmar y enviar', 'Edit': 'Editar',
  'Thank you. Your feedback has been recorded.': 'Gracias. Tus comentarios quedaron registrados.', 'Unknown store': 'Tienda desconocida', 'Unknown (I am not sure)': 'Desconocida (no estoy seguro)',
  'I would like a reply': 'Quiero una respuesta', 'AI answer': 'Respuesta de IA', 'Thinking…': 'Pensando…', 'Try again': 'Intentar de nuevo',
  // Home Mode and BananaNews
  'My bananas at home': 'Mis plátanos en casa', 'Home Mode': 'Modo Casa', 'Check now': 'Revisar ahora', 'Reminders': 'Recordatorios', 'Finished': 'Terminado',
  'Time to check': 'Hora de revisar', 'Bought today': 'Comprados hoy', 'At home': 'En casa',
  'Follow this bunch at home?': '¿Seguir este racimo en casa?', 'Follow this bunch at home': 'Seguir este racimo en casa',
  "We'll remind you to check it. A quick scan at home shows how fast it's ripening, with tips to slow it down or speed it up.":
    'Te recordaremos revisarlo. Un escaneo rápido en casa muestra qué tan rápido madura, con consejos para hacerlo más lento o más rápido.',
  'Following your bunch': 'Siguiendo tu racimo', 'Reminders for this bunch': 'Recordatorios para este racimo',
  'Save My Banana to your home screen': 'Guarda My Banana en tu pantalla de inicio', 'Add it now': 'Agregar ahora', 'Show me how': 'Muéstrame cómo',
  'Phone notifications': 'Notificaciones del teléfono', 'Turn on notifications': 'Activar notificaciones', 'Notifications are on': 'Notificaciones activadas',
  'Email reminders': 'Recordatorios por correo', 'Email me reminders': 'Envíame recordatorios', 'Calendar reminders': 'Recordatorios en el calendario',
  'Add to my calendar': 'Agregar a mi calendario', 'Turn off reminders for this bunch': 'Desactivar recordatorios para este racimo',
  "We use this email only for this bunch's reminders and delete it when the bunch closes.": 'Usamos este correo solo para los recordatorios de este racimo y lo borramos cuando el racimo se cierra.',
  "One tap adds the check-in times to your phone's calendar. No sign-in needed.": 'Un toque agrega las horas de revisión al calendario de tu teléfono. No necesitas iniciar sesión.',
  "You'll also see a reminder on the My Banana home screen. One reminder a day at most, between 8 a.m. and 8 p.m. Reminders stop when you finish the bunch, after 7 days, or after two reminders with no check-in.":
    'También verás un recordatorio en la pantalla de inicio de My Banana. Un recordatorio al día como máximo, entre las 8 a. m. y las 8 p. m. Los recordatorios terminan cuando cierras el racimo, después de 7 días o después de dos recordatorios sin revisión.',
  'Storage tip': 'Consejo para guardarlos', 'This bunch is finished': 'Este racimo se terminó',
  'Ripening at home depends on temperature, so these are guides, not promises. Home scans are for you; they never count toward a store\'s reports or ratings.':
    'La maduración en casa depende de la temperatura, así que esto es una guía, no una promesa. Los escaneos en casa son para ti; nunca cuentan en los reportes ni las calificaciones de la tienda.',
  'How did this bunch turn out?': '¿Cómo resultó este racimo?', 'Pick one': 'Elige una', 'Eaten as planned': 'Comidos como lo planeé',
  'Ripened too fast': 'Maduraron muy rápido', 'Ripened too slowly': 'Maduraron muy lento', 'Problem inside the peel': 'Problema dentro de la cáscara',
  'What did you find? (optional)': '¿Qué encontraste? (opcional)', 'Add a photo (optional)': 'Agregar una foto (opcional)',
  "Your answer and photo go to the brand's quality team without your name.": 'Tu respuesta y tu foto van al equipo de calidad de la marca sin tu nombre.',
  'Send and close this bunch': 'Enviar y cerrar este racimo', 'Bananas I followed home': 'Plátanos que seguí en casa', 'Following now': 'Siguiendo ahora',
  'BananaNews · In a Banana Minute': 'BananaNews · En un Minuto Banana', 'In a Banana Minute': 'En un Minuto Banana', 'See all': 'Ver todo',
  'In a Banana Minute: short pieces you can finish in about the time it takes to eat a banana.': 'En un Minuto Banana: piezas cortas que terminas en el tiempo que tardas en comerte un plátano.',
  'I finished this minute': 'Terminé este minuto', 'Finished ✓': 'Terminado ✓', 'Learn more': 'Más información', 'Watch the video': 'Ver el video',
  'No minutes yet. Check back soon.': 'Todavía no hay minutos. Vuelve pronto.',
  'Tap Check now to scan your bunch at home.': 'Toca Revisar ahora para escanear tu racimo en casa.', 'Reminders are off for this bunch.': 'Los recordatorios están desactivados para este racimo.',
  'Spotty and sweet: eat soon.': 'Con pintas y dulces: cómelos pronto.', 'Ripe Ready: good to eat now.': 'Maduro listo: buenos para comer ahora.',
  'Ripening faster than you planned.': 'Maduran más rápido de lo que planeaste.', 'Ripe ahead of your plan.': 'Maduros antes de lo que planeaste.',
  // banana coupons
  'Banana coupons near you': 'Cupones de plátanos cerca de ti', 'Save': 'Ahorra', 'Get a banana coupon': 'Obtener un cupón de plátanos',
  'Banana coupons': 'Cupones de plátanos', 'Coupons': 'Cupones', 'Coupon': 'Cupón',
  "Pick a store, claim a coupon, and show it at the register. Each coupon takes money off your bananas when you spend the store's minimum.":
    'Elige una tienda, reclama un cupón y muéstralo en la caja. Cada cupón te descuenta dinero en tus plátanos cuando gastas el mínimo de la tienda.',
  'My banana coupons': 'Mis cupones de plátanos', 'Stores with coupons': 'Tiendas con cupones',
  "One coupon per phone at each store each week. Coupons can't be exchanged for cash.": 'Un cupón por teléfono en cada tienda cada semana. Los cupones no se cambian por dinero.',
  'For the cashier': 'Para el cajero',
  'Ring up the bananas as usual, take the coupon off as a discount, then enter the store PIN and the purchase total before the coupon.':
    'Marca los plátanos como siempre, aplica el cupón como descuento y luego escribe el PIN de la tienda y el total de la compra antes del cupón.',
  'Purchase total before coupon': 'Total de la compra antes del cupón', 'Store PIN': 'PIN de la tienda', 'Mark coupon used': 'Marcar cupón como usado',
  'Cashier: redeem on this phone': 'Cajero: canjear en este teléfono', 'See all my coupons': 'Ver todos mis cupones',
  'Show': 'Mostrar', 'Claim': 'Reclamar', 'Show my coupon': 'Mostrar mi cupón', 'Used': 'Usado', 'Expired': 'Vencido',
  'None left right now': 'No quedan por ahora', 'No stores are offering coupons right now. Check back soon.': 'Ninguna tienda ofrece cupones ahora. Vuelve pronto.',
  'Show this code at the register. The cashier rings up your bananas, then takes the coupon off.': 'Muestra este código en la caja. El cajero marca tus plátanos y luego descuenta el cupón.',
  'Enter the purchase total and the store PIN.': 'Escribe el total de la compra y el PIN de la tienda.',
  'Unlock a coupon by scanning the My Banana sign at the store\'s banana display. At checkout, scan the sign by the register to show your coupon barcode.':
    'Desbloquea un cupón escaneando el letrero de My Banana en el exhibidor de plátanos de la tienda. Al pagar, escanea el letrero junto a la caja para mostrar el código de barras de tu cupón.',
  "One coupon per phone at each store each week. Good the day you unlock it. Coupons can't be exchanged for cash.": 'Un cupón por teléfono en cada tienda cada semana. Vale el día que lo desbloqueas. Los cupones no se cambian por dinero.',
  'Unlock in store': 'Desbloquear en la tienda', 'None left': 'No quedan', 'Open my coupon': 'Abrir mi cupón', 'Open': 'Abrir', 'Good today': 'Vale hoy',
  'Shown at the register': 'Mostrado en la caja', 'Unlocked today': 'Desbloqueado hoy', 'Scan the sign at the banana display to unlock': 'Escanea el letrero del exhibidor de plátanos para desbloquear',
  'At checkout': 'Al pagar', 'Scan the My Banana sign by the register with your phone camera.': 'Escanea con la cámara de tu teléfono el letrero de My Banana junto a la caja.',
  'Your coupon barcode opens here. Hand your phone to the cashier.': 'El código de barras de tu cupón se abre aquí. Dale tu teléfono al cajero.',
  'Cashier: scan this barcode': 'Cajero: escanee este código de barras',
  "If the scanner can't read the phone, type the numbers above. Turn your screen brightness up if it helps.": 'Si el escáner no lee el teléfono, escriba los números de arriba. Subir el brillo de la pantalla puede ayudar.',
  'Ring up your bananas and the rest of your order first. The coupon goes on at the end.': 'Primero se marcan los plátanos y el resto de la compra. El cupón se aplica al final.',
  'Unlocked. Good today, until the store closes or midnight.': 'Desbloqueado. Vale hoy, hasta que cierre la tienda o la medianoche.',
  'Use my location': 'Usar mi ubicación', 'Or your ZIP code': 'O tu código postal', 'Finding you…': 'Buscando tu ubicación…',
  'Closest stores first.': 'Primero las tiendas más cercanas.', 'From your link': 'De tu enlace',
  // welcome
  'Check your banana color in seconds': 'Revisa el color de tus plátanos en segundos',
  'Point your phone camera at the bananas. We show which of four color stages they are today.': 'Apunta la cámara de tu teléfono a los plátanos. Te mostramos en cuál de las cuatro etapas de color están hoy.',
  'Scan with your camera': 'Escanea con tu cámara', 'See your color stage and save it': 'Mira tu etapa de color y guárdala', 'Answer a short survey': 'Responde una encuesta corta',
  'Run a grocery store?': '¿Tienes una tienda de comestibles?', 'Become a Founding Store': 'Hazte Tienda Fundadora',
  'Start scan': 'Empezar a escanear', 'Save to my home screen': 'Guardar en mi pantalla de inicio', 'See my saved scans': 'Ver mis escaneos guardados',
  'No app download. By continuing you agree that we save your scan photos, color result, store and phone type (model, system, browser) for this pilot. Photos help the color reading improve and are deleted within 150 days.':
    'No hay que descargar ninguna app. Al continuar, aceptas que guardemos las fotos de tu escaneo, el resultado de color, la tienda y el tipo de teléfono (modelo, sistema, navegador) para este piloto. Las fotos ayudan a mejorar la lectura del color y se borran en un plazo de 150 días.',
  'Your 5-minute session has ended. Tap Start scan to begin a new one.': 'Tu sesión de 5 minutos terminó. Toca Empezar a escanear para comenzar otra.',
  'Your scan is saved. Your 5-minute session has ended. Tap Start scan to begin a new one.': 'Tu escaneo está guardado. Tu sesión de 5 minutos terminó. Toca Empezar a escanear para comenzar otra.',
  // register
  'Register your scans': 'Registra tus escaneos', 'Registering is optional. It tells us who is using the scan during the pilot.': 'Registrarte es opcional. Nos dice quién usa el escaneo durante el piloto.',
  'First name': 'Nombre', 'Email or mobile number': 'Correo o número de celular', 'You may contact me about this pilot.': 'Pueden contactarme sobre este piloto.',
  'Saved with every scan, registered or not: scan photos, color stage, store, phone model, system, browser, and the date and time on your phone.':
    'Se guarda con cada escaneo, con o sin registro: fotos del escaneo, etapa de color, tienda, modelo de teléfono, sistema, navegador y la fecha y hora de tu teléfono.',
  'Register and scan': 'Registrarme y escanear', 'Skip and scan without registering': 'Omitir y escanear sin registrarme',
  'Add your first name or a contact, or choose Skip.': 'Escribe tu nombre o un contacto, o elige Omitir.',
  'Could not register right now. Check your connection, or skip for now.': 'No se pudo registrar ahora. Revisa tu conexión u omite este paso por ahora.',
  // store
  'Which store are you at?': '¿En qué tienda estás?', 'Find your store': 'Busca tu tienda', 'Store name, city or ZIP': 'Nombre de la tienda, ciudad o código postal',
  'Pilot stores': 'Tiendas del piloto', 'Type the store name and city': 'Escribe el nombre de la tienda y la ciudad', 'Store name, city': 'Nombre de la tienda, ciudad',
  'We remember your store on this phone. You can change it before any scan.': 'Recordamos tu tienda en este teléfono. Puedes cambiarla antes de cualquier escaneo.',
  'My store is not listed': 'Mi tienda no aparece', 'Type my store': 'Escribir mi tienda', 'Loading stores…': 'Cargando tiendas…',
  'Please pick your store.': 'Elige tu tienda.', 'Please type the store name and city.': 'Escribe el nombre de la tienda y la ciudad.',
  // brand
  'Which banana brand are you shopping for?': '¿Qué marca de plátanos vas a comprar?', 'This step is optional. It lets us show tips for the brand you are buying.': 'Este paso es opcional. Nos permite mostrarte consejos de la marca que compras.',
  'Find a brand': 'Busca una marca', 'Brand name': 'Nombre de la marca', 'Brands': 'Marcas', 'Skip this step': 'Omitir este paso', 'Loading brands…': 'Cargando marcas…',
  'Store Brand / Other': 'Marca de la tienda / Otra',
  'The brand list is not available right now. You can skip this step.': 'La lista de marcas no está disponible ahora. Puedes omitir este paso.',
  'No brand matches. Try another name, or skip this step.': 'Ninguna marca coincide. Prueba otro nombre u omite este paso.',
  // eating plan
  'When do you want to eat your bananas?': '¿Cuándo quieres comer tus plátanos?', "We'll help you choose the right ripeness for your plans.": 'Te ayudamos a elegir la madurez correcta para tus planes.',
  'Pick one': 'Elige una', 'Continue to Scan': 'Continuar al escaneo', 'Update My Result': 'Actualizar mi resultado',
  "I'm ready to enjoy them now.": 'Quiero disfrutarlos ya.', 'I want them ready soon.': 'Los quiero listos pronto.', "I'm planning ahead.": 'Estoy planeando con tiempo.', 'I want them to last longer.': 'Quiero que duren más.',
  'In 2–3 Days': 'En 2 a 3 días', 'Later This Week': 'Más adelante esta semana',
  'Eat today': 'Comer hoy', 'Eat tomorrow': 'Comer mañana', 'Eat in 2–3 days': 'Comer en 2 a 3 días', 'Eat later this week': 'Comer más adelante esta semana',
  // scan
  'Warning: this phone\'s camera may not scan well.': 'Aviso: la cámara de este teléfono podría no escanear bien.', 'Try anyway': 'Intentar de todos modos',
  'Turn on light': 'Encender la luz', 'Turn off light': 'Apagar la luz', 'Take a photo instead': 'Tomar una foto en su lugar', 'Scan now': 'Escanear ahora',
  'Hold the phone 12 to 24 inches from the bananas and fit them inside the box. Hold steady. Good light helps.': 'Sostén el teléfono a 12 o 24 pulgadas (30 a 60 cm) de los plátanos y ponlos dentro del recuadro. No lo muevas. La buena luz ayuda.',
  'Starting camera…': 'Iniciando la cámara…', 'Camera ready. Tap Scan now.': 'Cámara lista. Toca Escanear ahora.', 'Camera is off until you choose Try anyway.': 'La cámara está apagada hasta que elijas Intentar de todos modos.',
  'Camera permission is off.': 'El permiso de la cámara está desactivado.', 'This phone could not start the live camera.': 'Este teléfono no pudo iniciar la cámara en vivo.',
  'Allow the camera for this page and reload, or take a photo instead.': 'Permite la cámara para esta página y vuelve a cargarla, o toma una foto en su lugar.',
  'You can still scan: take a photo instead.': 'Aún puedes escanear: toma una foto en su lugar.',
  'Point the camera at the bananas': 'Apunta la cámara a los plátanos', 'Reading color… hold steady': 'Leyendo el color… no lo muevas',
  'Low light. Reading color… a light will help': 'Poca luz. Leyendo el color… una luz ayudará', 'Too dark. Move toward more light.': 'Muy oscuro. Muévete hacia más luz.',
  'Too much glare. Tilt the phone a little.': 'Demasiado reflejo. Inclina un poco el teléfono.', 'Looking for bananas… fit them inside the box': 'Buscando plátanos… ponlos dentro del recuadro',
  'We could not read a clear color.': 'No pudimos leer un color claro.', 'Saving your scan…': 'Guardando tu escaneo…', 'Reading your photo…': 'Leyendo tu foto…',
  'Could not save this scan. Check your connection and try again.': 'No se pudo guardar este escaneo. Revisa tu conexión e inténtalo de nuevo.',
  'There is too much glare. Tilt the phone a little, then try again.': 'Hay demasiado reflejo. Inclina un poco el teléfono e inténtalo de nuevo.',
  'You are too close. Move back to 12 to 24 inches, then try again.': 'Estás demasiado cerca. Aléjate a 12 o 24 pulgadas e inténtalo de nuevo.',
  'Move closer, to 12 to 24 inches, so the bananas fill the box, then try again.': 'Acércate, a 12 o 24 pulgadas, para que los plátanos llenen el recuadro, e inténtalo de nuevo.',
  // result
  'Your color today': 'Tu color hoy', 'Your plan': 'Tu plan', 'Change when I want to eat them': 'Cambiar cuándo quiero comerlos', 'Good for': 'Bueno para',
  'Good Match': 'Buena opción', 'May Be Ready Earlier': 'Pueden estar listos antes', 'May Need More Time': 'Pueden necesitar más tiempo',
  'These bananas look right for eating today.': 'Estos plátanos se ven bien para comer hoy.', 'These bananas look right for eating about tomorrow.': 'Estos plátanos se ven bien para comer más o menos mañana.',
  'These bananas may become more yellow over the next few days.': 'Estos plátanos pueden ponerse más amarillos en los próximos días.', 'Greener bananas like these usually keep the longest.': 'Los plátanos más verdes como estos suelen durar más.',
  'These bananas are further along than your plan. They may be ready before you want them. A greener bunch may suit you better.': 'Estos plátanos están más maduros que tu plan. Pueden estar listos antes de lo que quieres. Un racimo más verde podría convenirte más.',
  'These bananas are greener than your plan. They may need more time before they are how you like them. A more yellow bunch may suit you better.': 'Estos plátanos están más verdes que tu plan. Pueden necesitar más tiempo para quedar como te gustan. Un racimo más amarillo podría convenirte más.',
  'Spotty bananas are soft and sweet. They suit shoppers who like a softer banana today.': 'Los plátanos con manchas son suaves y dulces. Son buenos para quien prefiere un plátano más suave hoy.',
  'Actual ripening depends on storage conditions.': 'La maduración real depende de cómo se guarden.',
  'This is the color measured from your pictures today. The match with your plan is a shopping suggestion, not a promise of when the bananas will be ready.': 'Este es el color medido en tus fotos de hoy. La comparación con tu plan es una sugerencia de compra, no una promesa de cuándo estarán listos los plátanos.',
  'Does this match what you see?': '¿Coincide con lo que ves?', 'Which stage do you see?': '¿Qué etapa ves?',
  'Did you find bananas that fit?': '¿Encontraste plátanos que te sirvan?', 'Yes, found my match': 'Sí, encontré los míos', 'Close enough': 'Casi', 'No, too green': 'No, muy verdes', 'No, too ripe': 'No, muy maduros',
  'How do they look?': '¿Cómo se ven?', 'Pick any that apply. It helps the store and the grower. This is your opinion; it does not say who caused a problem.': 'Elige todas las que apliquen. Ayuda a la tienda y al productor. Es tu opinión; no dice quién causó un problema.',
  'Pick any that apply': 'Elige todas las que apliquen', 'Looks great': 'Se ven muy bien', 'Bruising or soft spots': 'Golpes o partes blandas', 'Too many brown spots': 'Demasiadas manchas cafés',
  'Split or broken peel': 'Cáscara rota o abierta', 'Color looks uneven or off': 'Color disparejo o raro', 'Damaged stems': 'Tallos dañados', 'Something else': 'Otra cosa',
  'Anything to add? (optional)': '¿Algo más? (opcional)', 'Please do not include names or phone numbers.': 'Por favor no incluyas nombres ni números de teléfono.',
  'Are you taking these home?': '¿Te llevas estos?', 'No, wrong ripeness': 'No, no tienen la madurez que quiero', 'No, condition': 'No, por su estado',
  'Send and save scan': 'Enviar y guardar escaneo', 'Scan another bunch': 'Escanear otro racimo', 'Scan Another Bunch': 'Escanear otro racimo',
  'Please answer: Did you find bananas that fit?': 'Responde: ¿Encontraste plátanos que te sirvan?', 'Please answer: Are you taking these home?': 'Responde: ¿Te llevas estos?',
  'Could not save. Check your connection and try again.': 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.',
  'Store offer': 'Oferta de la tienda', 'From your store': 'De tu tienda', 'The store sets this offer and its price. It does not change your color result.': 'La tienda define esta oferta y su precio. No cambia tu resultado de color.',
  'Banana tips': 'Consejos sobre plátanos', 'Banana tips from My Banana': 'Consejos de My Banana sobre plátanos', 'Banana tip': 'Consejo', 'Loading tips…': 'Cargando consejos…',
  'Tips are not available right now.': 'Los consejos no están disponibles ahora.', 'Tips are not available right now. Please try again later.': 'Los consejos no están disponibles ahora. Inténtalo más tarde.',
  'Back to my result': 'Volver a mi resultado', 'Nothing here yet.': 'Aún no hay nada aquí.',
  'About': 'Acerca de', 'Articles': 'Artículos', 'Ripeness by stage': 'Madurez por etapa', 'Storing your bananas': 'Cómo guardar tus plátanos', 'Recipes': 'Recetas', 'Videos': 'Videos',
  'Questions and answers': 'Preguntas y respuestas', 'Pictures': 'Fotos', 'Waste less': 'Desperdicia menos', 'More resources': 'Más recursos', 'Brand website': 'Sitio de la marca',
  'Watch the video': 'Ver el video', 'Open the website': 'Abrir el sitio', 'Read more': 'Leer más',
  // stages and uses
  'Green': 'Verde', 'Firm Ready': 'Firme y listo', 'Ripe Ready': 'Maduro y listo', 'Spotty': 'Con manchas',
  'Mostly green': 'Casi todo verde', 'Half yellow, half green': 'Mitad amarillo, mitad verde', 'Mostly yellow': 'Casi todo amarillo', 'Yellow with dark spots': 'Amarillo con manchas oscuras',
  'Ripen at home': 'Madurar en casa', 'Cook now': 'Cocinar ya', 'Plantain-style': 'Estilo plátano macho', 'Lunchbox': 'Lonchera', 'Snacking': 'Bocadillo', 'Slicing': 'En rodajas',
  'Cereal': 'Cereal', 'Smoothies': 'Licuados', 'For the kids': 'Para los niños', 'Banana bread': 'Pan de plátano', 'Freeze': 'Congelar', 'Pancakes': 'Panqueques',
  'Your scan': 'Tu escaneo',
  // survey
  'Scan saved. A few quick questions': 'Escaneo guardado. Unas preguntas rápidas', 'Send answers': 'Enviar respuestas', 'Skip survey': 'Omitir encuesta', 'No thanks': 'No, gracias',
  'Take the survey': 'Responder la encuesta', 'Take the survey and get my reward': 'Responder la encuesta y recibir mi premio',
  'Could not send your answers. Check your connection and try again.': 'No se pudieron enviar tus respuestas. Revisa tu conexión e inténtalo de nuevo.',
  'Did the scan help you choose your bananas?': '¿El escaneo te ayudó a elegir tus plátanos?', 'A little': 'Un poco', 'What should we improve?': '¿Qué deberíamos mejorar?',
  'Thank you. This phone already took part in this survey.': 'Gracias. Este teléfono ya participó en esta encuesta.',
  'Thank you. This survey has just closed, so no reward could be issued.': 'Gracias. Esta encuesta acaba de cerrar, así que no se pudo dar un premio.',
  'This code is also kept under My scans on this phone.': 'Este código también queda guardado en Mis escaneos en este teléfono.', 'Show this code at checkout': 'Muestra este código al pagar',
  // thanks / saved / exit / install
  'Thanks for telling us what you see.': 'Gracias por contarnos lo que ves.', 'Your store uses these answers to order the ripeness shoppers want.': 'Tu tienda usa estas respuestas para pedir la madurez que quieren los clientes.',
  'My scans': 'Mis escaneos', 'Saved on this phone.': 'Guardados en este teléfono.', 'No saved scans yet.': 'Aún no hay escaneos guardados.', 'Thank you. Your scan is saved.': 'Gracias. Tu escaneo está guardado.',
  'My coupons': 'Mis cupones', 'Survey done': 'Encuesta hecha', 'No survey': 'Sin encuesta', 'Used': 'Usado', 'No longer valid': 'Ya no es válido',
  'Scan again': 'Escanear de nuevo', 'Exit app': 'Salir de la app', "You're all done": 'Terminaste',
  'Thank you for scanning. Your session has ended and the camera is off. You can close this page now.': 'Gracias por escanear. Tu sesión terminó y la cámara está apagada. Ya puedes cerrar esta página.',
  'Start a new session': 'Empezar una nueva sesión', 'Save to your screen': 'Guarda en tu pantalla', 'Keep My Banana one tap away. It opens like an app, with nothing to download.': 'Ten My Banana a un toque. Se abre como una app, sin descargar nada.',
  'Add it now': 'Agregar ahora', 'Tap the Share button.': 'Toca el botón Compartir.', 'Tap Add to Home Screen.': 'Toca Agregar a inicio.', 'Tap Add.': 'Toca Agregar.',
  'Tap the three-dot menu.': 'Toca el menú de tres puntos.', 'Tap Add to Home screen.': 'Toca Agregar a la pantalla principal.', 'Tap Install or Add.': 'Toca Instalar o Agregar.',
  'Open the browser menu.': 'Abre el menú del navegador.', 'Choose Install or Create shortcut.': 'Elige Instalar o Crear acceso directo.', 'The icon appears on your desktop.': 'El ícono aparece en tu escritorio.',
  'Computer (Chrome or Edge)': 'Computadora (Chrome o Edge)', 'Go to scan': 'Ir a escanear',
};

// Text that carries a number or a name.
const RULES = [
  [/^Step (\d+) of (\d+)$/, (m, a, b) => 'Paso ' + a + ' de ' + b],
  [/^Stage (\d)$/, (m, a) => 'Etapa ' + a],
  [/^Stage (\d): (.+)$/, (m, a, b) => 'Etapa ' + a + ': ' + tr(b)],
  [/^Store: (.+)$/, (m, a) => 'Tienda: ' + a],
  [/^Phone detected: (.+)$/, (m, a) => 'Teléfono detectado: ' + a],
  [/^About (\d+) in\. Good distance\.$/, (m, a) => 'Unas ' + a + ' pulg. Buena distancia.'],
  [/^About (\d+) in\. Move closer\.$/, (m, a) => 'Unas ' + a + ' pulg. Acércate.'],
  [/^About (\d+) in\. Move back\.$/, (m, a) => 'Unas ' + a + ' pulg. Aléjate.'],
  [/^Too close\. Move back\.$/, () => 'Muy cerca. Aléjate.'],
  [/^Scan saved\. (\d+) quick questions$/, (m, a) => 'Escaneo guardado. ' + a + ' preguntas rápidas'],
  [/^Scan saved\. One quick question$/, () => 'Escaneo guardado. Una pregunta rápida'],
  [/^Scan saved\. A short survey from (.+)$/, (m, a) => 'Escaneo guardado. Una encuesta corta de ' + a],
  [/^Sponsored by (.+)$/, (m, a) => 'Patrocinado por ' + a],
  [/^A note from (.+)$/, (m, a) => 'Un mensaje de ' + a],
  [/^(.+) banana tips$/, (m, a) => 'Consejos de ' + a + ' sobre plátanos'],
  [/^Please answer: (.+)$/, (m, a) => 'Responde: ' + tr(a)],
  [/^(\d+)\. (.+?)( \(optional\))?$/, (m, a, b, c) => a + '. ' + tr(b) + (c ? ' (opcional)' : '')],
  [/^Your bananas are between Stage (\d) and Stage (\d)\. They lean toward Stage (\d): (.+)\.$/, (m, a, b, c, d) => 'Tus plátanos están entre la Etapa ' + a + ' y la Etapa ' + b + '. Se acercan más a la Etapa ' + c + ': ' + tr(d) + '.'],
  [/^Matched against the color chart\.(.*)$/, (m, a) => 'Comparado con la tabla de colores.' + trTail(a)],
  [/^Matched against the color chart and (\d+) staff pictures?\.(.*)$/, (m, a, b) => 'Comparado con la tabla de colores y ' + a + ' foto(s) del personal.' + trTail(b)],
  [/^There is no brand content for (.+) yet, so these are My Banana's general tips\.$/, (m, a) => 'Aún no hay contenido de la marca ' + a + ', así que estos son consejos generales de My Banana.'],
];
const TAILS = [[/ (\d+) of (\d+) color checks agree\./, (m, a, b) => ' ' + a + ' de ' + b + ' revisiones de color coinciden.'], [/ The light was low, so this reading is less certain\./, () => ' Había poca luz, así que esta lectura es menos segura.']];
function trTail(s) { let out = s; TAILS.forEach(([re, f]) => { out = out.replace(re, f); }); return out; }
function trJoined(s) { return s.includes(' · ') ? s.split(' · ').map((p) => ES[p] || p).join(' · ') : null; }

export function tr(s) {
  if (!s) return s;
  if (ES[s] !== undefined) return ES[s];
  for (const [re, f] of RULES) { const m = s.match(re); if (m) return f(...m); }
  const j = trJoined(s); if (j && j !== s) return j;
  // a few sentences joined: translate each that is known
  const parts = s.split(/(?<=[.!?])\s+/);
  if (parts.length > 1 && parts.some((p) => ES[p])) return parts.map((p) => ES[p] || p).join(' ');
  return s;
}

let lang = 'en';
try { lang = localStorage.getItem('mb.lang') === 'es' ? 'es' : 'en'; } catch (e) { /* private mode */ }
export const getLang = () => lang;
const ORIG = new WeakMap();
const ATTRS = ['placeholder', 'aria-label', 'alt'];
let busy = false;
function doText(node) {
  if (!ORIG.has(node) || (node.nodeValue !== ORIG.get(node).shown)) ORIG.set(node, { en: node.nodeValue, shown: null });
  const rec = ORIG.get(node);
  const raw = rec.en, t = raw.trim();
  if (!t) return;
  const want = lang === 'es' ? raw.replace(t, tr(t.replace(/\s+/g, ' '))) : raw;
  if (node.nodeValue !== want) node.nodeValue = want;
  rec.shown = want;
}
function doAttrs(elm) {
  ATTRS.forEach((a) => {
    if (!elm.hasAttribute || !elm.hasAttribute(a)) return;
    const key = 'data-en-' + a;
    const cur = elm.getAttribute(a);
    if (!elm.hasAttribute(key) || (cur !== elm.getAttribute(key) && cur !== tr(elm.getAttribute(key)))) elm.setAttribute(key, cur);
    const en = elm.getAttribute(key), want = lang === 'es' ? tr(en) : en;
    if (cur !== want) elm.setAttribute(a, want);
  });
}
function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) { if (!root.parentElement || !['SCRIPT', 'STYLE', 'TEXTAREA'].includes(root.parentElement.tagName)) doText(root); return; }
  if (root.nodeType !== 1 || ['SCRIPT', 'STYLE'].includes(root.tagName)) return;
  if (root.hasAttribute('data-no-translate')) return;
  doAttrs(root);
  if (root.tagName === 'TEXTAREA') return;   // what the shopper typed is never touched
  root.childNodes.forEach(walk);
}
export function applyLang() {
  busy = true;
  document.documentElement.lang = lang === 'es' ? 'es' : 'en';
  walk(document.body);
  document.querySelectorAll('[data-lang-toggle]').forEach((b) => { b.textContent = lang === 'es' ? 'English' : 'Español'; b.setAttribute('lang', lang === 'es' ? 'en' : 'es'); });
  busy = false;
}
export function setLang(l) { lang = l === 'es' ? 'es' : 'en'; try { localStorage.setItem('mb.lang', lang); } catch (e) { /* ignore */ } applyLang(); }
export function startI18n() {
  new MutationObserver((list) => {
    if (busy) return;
    busy = true;
    list.forEach((m) => {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttrs(m.target);
      else m.addedNodes.forEach(walk);
    });
    busy = false;
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  document.querySelectorAll('[data-lang-toggle]').forEach((b) => b.addEventListener('click', () => setLang(lang === 'es' ? 'en' : 'es')));
  applyLang();
}
