---
verifier: agent
accounts: user
platform: android
data: seed
source: "feat/android-notification-icon"
---
# Las notificaciones de Android muestran el logo, no un círculo blanco

**Preparación:** Una build nativa nueva de Android (el icono no llega por OTA) y una cuenta que reciba notificaciones push.

**Pasos:**
1. Provoca una notificación push (por ejemplo, una solicitud o un recordatorio de evento) con la app en segundo plano.
2. Mira la barra de estado arriba del todo.
3. Despliega la notificación.

**Esperado:** En la barra de estado aparece la silueta blanca del logo (el libro abierto con las casas encima). Desplegada, la cabecera de la notificación muestra el mismo logo en terracota junto a «Cultuvilla».

**Roto se ve así:** Un círculo o cuadrado blanco liso en la barra de estado, o un círculo terracota en la notificación desplegada.
