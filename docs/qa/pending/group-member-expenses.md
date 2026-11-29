---
verifier: agent
accounts: admin, member
platform: any
data: seed
source: "feat/group-member-expenses"
---
# Gastos adelantados: enviar, aprobar y devolver

**Preparación:** Un grupo sembrado que lleva cuentas, con las cuentas NO públicas; una cuenta de la junta y una de integrante.

**Pasos:**
1. Como integrante, abre el grupo: aparece el botón Cuentas. Ábrelo, pulsa «He adelantado un gasto», escribe «Pan», 24,50 €, añade una foto del ticket y pulsa «Enviar a la junta».
2. Como junta, abre Cuentas: en «Gastos adelantados» abre «Ver justificante» y pulsa «Aprobar».
3. Como integrante, vuelve a Cuentas.
4. Como junta, pulsa «Marcar como devuelto» y confirma.

**Esperado:** En el paso 1 el integrante no ve las cuentas del grupo, solo su gasto «Pendiente de aprobar». Tras aprobarlo, las cuentas de la junta muestran el gasto «Pan (adelantado por …)» de 24,50 € y la línea «Pendiente de devolver a …: 24,50 €»; el integrante lo ve «Aprobado · pendiente de devolver». Tras el paso 4 queda «Devuelto» y la tarjeta de la junta desaparece.

**Roto se ve así:** el integrante no ve el botón Cuentas, o ve las cuentas sin que sean públicas; aprobar falla o no añade el gasto; el ticket lo ve otro integrante.
