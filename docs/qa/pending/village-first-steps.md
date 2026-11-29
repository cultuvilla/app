---
verifier: agent
accounts: user
platform: any
data: seed
source: "village-first-steps"
---
# Un pueblo vacío propone lo primero, y el Embajador se pide después

**Preparación:** Un pueblo activo sin Embajador, sin eventos ni artículos y con una o dos personas (en el emulador, «Solana de Prueba» tras unirse con una cuenta de vecino). Ten WhatsApp instalado en el dispositivo.

**Pasos:**
1. Abre el pueblo como integrante. Mira lo que hay justo bajo «Añadir contenido» / «Compartir pueblo».
2. Pulsa «Compartir en WhatsApp».
3. Vuelve y pulsa «Crear el primer evento»; publica un evento sencillo y vuelve al pueblo.
4. Baja hasta el final del contenido (después de «Lugares»).
5. Con la misma cuenta, añade una peña desde «Añadir contenido» → Peña, y vuelve al pueblo.
6. Abre un pueblo que sí tiene Embajador («Altozano de Prueba») con una cuenta de vecino y añade otra peña.

**Esperado:** En el paso 1 sale la tarjeta «Empieza a llenar Solana de Prueba» con «Crear el primer evento», «Escribir una noticia» y «Compartir en WhatsApp», y no sale «Quiero ser embajador». WhatsApp se abre con «Mira Solana de Prueba en Cultuvilla: …» listo para elegir el grupo. Tras publicar el evento la tarjeta desaparece y «Quiero ser embajador» aparece abajo, después de «Lugares». La peña del paso 5 aparece en «Peñas» en pocos segundos, sin «Pendiente», y quien la creó la administra. La del paso 6 queda pendiente de aprobación, como antes.

**Roto se ve así:** La tarjeta sale en un pueblo que ya tiene eventos o artículos, o a quien no es integrante; «Quiero ser embajador» sigue arriba con el pueblo vacío; WhatsApp no se abre ni sale la hoja de compartir; la peña del pueblo sin Embajador se queda «Pendiente», o la de Altozano se publica sin aprobación.
