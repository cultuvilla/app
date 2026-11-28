---
verifier: agent
accounts: admin
platform: any
data: seed
source: "event-prices-socio-tiers"
---
# Un evento con precios cobra a cada persona lo que le toca, y las cuentas del grupo lo suman

**Preparación:** Una cuenta administradora de una asociación con lista de socios, con al menos un socio que tenga una persona a cargo de menos de 12 años, y otra cuenta que no sea socia del grupo.

**Pasos:**
1. Con la administradora, crea un evento organizado por la asociación → Detalles → activa «Se paga en el evento». Escribe «quince» en «Precio general» y comprueba el aviso; luego pon 15, «Precio niños» 8 hasta 12 años y «Precio socios de …» 0. Publica.
2. Abre el evento: la sección «Precio» lista «Socios: gratis», «General: 15,00 €» y «Niños hasta 12 años: 8,00 €». Ábrelo también en la web (el enlace de compartir) y busca la misma línea de precios.
3. Con el socio, apúntate a ti y a tu persona a cargo; con la otra cuenta, apúntate tú y apunta a un adulto a cargo.
4. Vuelve a abrir el botón de inscripción con cada cuenta: cada persona apuntada muestra su precio.
5. Con la administradora, en la lista de asistentes marca como pagado al adulto que no es socio. Mira la línea «Cobrado … · Falta …».
6. Ve al grupo → Gestionar → Registros → Cuentas del año.

**Esperado:** El socio y su persona a cargo salen como «Socio · gratis»; la otra cuenta como «General · 15,00 €» y su adulto igual. La lista de asistentes dice «Cobrado 15,00 € · Falta 15,00 €». En las cuentas del año aparece «Eventos» con 15,00 €, la línea del evento con «falta por cobrar 15,00 €», y los ingresos y el saldo lo incluyen. La exportación de las cuentas trae una fila del evento. Un vecino que no organiza no ve precios en la lista de asistentes.

**Roto se ve así:** Un socio aparece con precio general (o un niño no socio con el general), el total no cuadra con los marcados como pagados, las cuentas del año no muestran el evento, o un vecino cualquiera ve lo que paga cada uno.
