---
verifier: agent
accounts: admin
platform: any
data: seed
source: "fix/walk-in-seat-no-account"
---
# Un apuntado en la puerta se puede quitar, y cancelar su evento avisa a los demás

**Preparación:** Una cuenta organizadora de un evento publicado del pueblo sembrado, y una segunda cuenta apuntada a ese evento desde la app.

**Pasos:**
1. Como organizador, abre el evento → Asistentes → añade a alguien en la puerta («Vecina de prueba»).
2. Pulsa la papelera de «Vecina de prueba» y confirma.
3. Vuelve a añadir a alguien en la puerta; luego edita el evento, cambia el título y guarda.
4. Cancela el evento.
5. Entra con la segunda cuenta y abre el Buzón.

**Esperado:** En el paso 2 «Vecina de prueba» desaparece de la lista sin ningún error. La segunda cuenta tiene en el Buzón «Evento actualizado» y «Evento cancelado».

**Roto se ve así:** Al quitar al apuntado en la puerta sale un error genérico y sigue en la lista; o la segunda cuenta no recibe ningún aviso del cambio ni de la cancelación.
