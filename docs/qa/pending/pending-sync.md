---
verifier: agent
accounts: admin
platform: any
data: seed
source: "pending-sync"
---
# Lo guardado sin conexión dice «Pendiente de enviar» hasta que llega al servidor

**Preparación:** Una cuenta que pueda crear eventos en un pueblo sembrado, y una imagen en la galería.

**Pasos:**
1. Pon el móvil en modo avión. Crea un evento con cartel y pulsa «Crear evento».
2. Espera unos 10 segundos mirando el botón; luego pulsa volver.
3. Cancela el aviso. Sal del formulario por otra vía (vuelve a pulsar volver y elige «Salir»), busca el evento en la portada del pueblo y ábrelo.
4. Quita el modo avión y espera unos segundos en la página del evento y en la portada.

**Esperado:** A los ~8 segundos el botón dice «Esperando conexión…» con el indicador girando. Al pulsar volver sale «El cartel aún no se ha subido · ¿Salir igualmente?» con «Salir» y «Cancelar»; «Cancelar» deja el formulario como estaba. La tarjeta del evento muestra «Pendiente de enviar» en lugar de su fecha, y su página lo muestra bajo el título. Al volver la conexión, ambas lo dejan de mostrar sin recargar.

**Roto se ve así:** El botón sigue girando en silencio; se sale del formulario sin aviso mientras el cartel no ha subido; el evento aparece como uno más sin aviso; o «Pendiente de enviar» se queda puesto después de que el servidor lo tenga.
