---
verifier: agent
accounts: admin, user
platform: any
data: seed
source: "feat/organizer-picker-own-groups"
---
# «Añadir grupo» solo ofrece los grupos de los que eres integrante

**Preparación:** El pueblo sembrado de e2e. `e2e-admin` es integrante de dos grupos (Ayuntamiento y la peña cerrada); hay otros grupos aprobados en el pueblo de los que no es. Una segunda cuenta que no sea integrante de ningún grupo.

**Pasos:**
1. Con `e2e-admin`, Crear → Evento → en «Grupos involucrados» pulsa «Añadir grupo».
2. Repite en Crear → Noticia, al proponer un cartel y un lugar, y al editar un cartel y un lugar.
3. Edita un evento que ya nombre un grupo del que `e2e-admin` no es integrante.
4. Con la cuenta sin grupos, abre «Añadir grupo» en Crear → Noticia.
5. En Vocabulario, al añadir una palabra, abre «Añadir grupo».

**Esperado:** En 1–2 la lista muestra solo sus dos grupos. En 3 el grupo ya nombrado sigue en la ficha y se puede quitar, pero no aparece en la lista. En 4 la lista vacía dice «Solo puedes añadir grupos de los que eres integrante, y aún no eres de ninguno en este pueblo.». En 5 siguen saliendo todos los grupos del pueblo.

**Roto se ve así:** Aparecen grupos de los que no es integrante; el grupo ya nombrado desaparece al abrir la ficha; o la lista vacía dice «No hay grupos en este pueblo.» habiendo grupos.
