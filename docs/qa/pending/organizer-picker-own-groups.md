---
verifier: agent
accounts: admin, user
platform: any
data: seed
source: "feat/organizer-picker-own-groups"
---
# «Añadir grupo» solo ofrece tus grupos, salvo al Equipo del pueblo

**Preparación:** El pueblo sembrado de e2e. Una cuenta sin rol de admin (`e2e-user`) que sea integrante de un grupo, habiendo otros grupos aprobados en el pueblo; una cuenta sin rol de admin que no sea de ningún grupo; y `e2e-admin`, del Equipo del pueblo.

**Pasos:**
1. Con `e2e-user`, Crear → Noticia → en «Grupos involucrados» pulsa «Añadir grupo».
2. Repite al proponer un cartel y un lugar, y al editar uno de cada que pueda editar.
3. Con `e2e-user`, edita algo que ya nombre un grupo del que no es integrante.
4. Con la cuenta sin grupos, abre «Añadir grupo» en Crear → Noticia.
5. Con `e2e-admin`, abre «Añadir grupo» en Crear → Evento.
6. En Vocabulario, al añadir una palabra, abre «Añadir grupo».

**Esperado:** En 1–2 la lista muestra solo los grupos de `e2e-user`. En 3 el grupo ya nombrado sigue en la ficha y se puede quitar, pero no aparece en la lista. En 4 la lista vacía dice «Solo puedes añadir grupos de los que eres integrante, y aún no eres de ninguno en este pueblo.». En 5 y 6 salen todos los grupos aprobados del pueblo.

**Roto se ve así:** Un usuario sin rol de admin ve grupos de los que no es integrante; el Equipo del pueblo no ve todos los grupos; el grupo ya nombrado desaparece al abrir la ficha; o la lista vacía dice «No hay grupos en este pueblo.» habiendo grupos.
