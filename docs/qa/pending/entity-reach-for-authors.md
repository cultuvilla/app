---
verifier: agent
accounts: admin
platform: any
data: seed
source: "entity-reach-for-authors"
---
# Quien puede editar un contenido ve cuántas visitas tiene

**Preparación:** Una cuenta que pueda editar un evento de un pueblo sembrado, y otra que no.

**Pasos:**
1. Con la cuenta que puede editar, abre el evento: bajo el título sale «N visitas».
2. Abre el enlace compartido del evento en una pestaña privada de un navegador del móvil, vuelve a la app y recarga el evento.
3. Abre el mismo evento con la cuenta que no puede editar.

**Esperado:** La línea es discreta (texto pequeño y gris). Tras el paso 2 el número ha subido. La segunda cuenta no ve ninguna línea de visitas.

**Roto se ve así:** La línea sale a cualquiera, no sale a quien edita, o el número no sube al abrir el enlace.
