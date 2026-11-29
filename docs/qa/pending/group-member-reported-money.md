---
verifier: agent
accounts: admin, member
platform: any
data: seed
source: "feat/group-member-reported-money"
---
# «He pagado», cobradores en efectivo y efectivo sin ingresar

**Preparación:** Un grupo sembrado con cuota configurada, una cuenta de la junta y una cuenta de integrante con la cuota pendiente.

**Pasos:**
1. Como integrante, abre Cuota → «He pagado». Deja el importe propuesto, elige Bizum, añade una foto del justificante y pulsa «Avisar a la junta».
2. Como junta, abre Cobros: toca «Pagos avisados por socios», abre «Ver justificante» y pulsa «Comprobado».
3. Como junta, ⋯ → «Quién puede cobrar» y activa al integrante.
4. Como integrante, en Cuota aparece «Cobras cuotas en efectivo»: pulsa «Cobrar en efectivo», busca a otro socio y toca «Efectivo».
5. Como junta, en Cobros toca su nombre en «Efectivo sin ingresar» → «Marcar como ingresado» y confirma.

**Esperado:** Tras el paso 1 la cuota del integrante sale PAGADA y en Cobros cuenta como pagada. El justificante se abre para la junta. En el paso 4 solo se ofrece «Efectivo», y la tarjeta dice «Tienes 30,00 € en mano, sin entregar». Tras el paso 5 el nombre desaparece de «Efectivo sin ingresar» y la tarjeta del integrante dice que no tiene efectivo pendiente.

**Roto se ve así:** «He pagado» falla con un error de permisos; el justificante no abre o lo ve otro integrante; el cobrador puede elegir Bizum o no ve a quién cobrar; el efectivo sigue en su mano después de marcarlo ingresado.
