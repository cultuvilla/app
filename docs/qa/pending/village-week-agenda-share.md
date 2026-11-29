---
verifier: agent
accounts: any
platform: any
data: seed
source: "feat/village-week-agenda-share"
---
# «Compartir la semana» manda la agenda de los próximos siete días en un solo mensaje

**Preparación:** Un pueblo sembrado con al menos un evento público en los próximos siete días y, a ser posible, un evento privado de un grupo esa misma semana. Entra con una cuenta que sea integrante del pueblo.

**Pasos:**
1. Abre el inicio del pueblo. En la fila de acciones, junto a «Compartir pueblo», pulsa «Compartir la semana».
2. En la hoja de compartir del sistema, elige WhatsApp (o una app de notas) y mira el texto.
3. Copia el enlace de una de las líneas y ábrelo en un navegador sin sesión.
4. Sal del pueblo como integrante (o entra con un invitado) y vuelve al inicio.

**Esperado:** El mensaje empieza con «Esta semana en <pueblo>:», sigue con una línea por evento público, el más cercano primero («• Sáb 29 · 18:00 — Título» y debajo su enlace) y termina con «Toda la agenda de <pueblo>: <enlace>». El evento privado no aparece. El enlace abre la página pública del evento. Sin ser integrante, el botón no se ve; tampoco cuando la semana no tiene eventos públicos.

**Roto se ve así:** El botón no aparece con eventos esta semana, o aparece para quien no es integrante; el mensaje incluye un evento privado, pasado o de dentro de más de una semana; un enlace lleva a una página de error; o el texto sale con claves en vez de frases («village.weekAgenda…»).
