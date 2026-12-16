---
verifier: agent
accounts: admin, user
platform: any
data: seed
source: "feat/propose-ayuntamiento"
---
# «Añadir grupo» ofrece Ayuntamiento mientras el pueblo no tenga uno

**Preparación:** Altozano, el pueblo sembrado de e2e, que ya trae un ayuntamiento: borra antes `organizations/e2e-org-ayto` en el emulador. `e2e-user`, integrante del pueblo, y `e2e-admin`, del Equipo.

**Pasos:**
1. Con `e2e-user`, Crear → Agrupación → elige el tipo «Ayuntamiento», pon nombre y una foto, y pulsa «Enviar solicitud».
2. Vuelve a Crear → Agrupación.
3. Con `e2e-admin`, abre el Buzón, rechaza la solicitud y abre Crear → Agrupación. Elige «Ayuntamiento», pon nombre y envíalo.
4. Aprueba esa solicitud desde el Buzón y abre otra vez Crear → Agrupación.

**Esperado:** En 1 la solicitud queda pendiente, con su foto. En 2 «Ayuntamiento» ya no aparece entre los tipos. En 3 vuelve a aparecer tras el rechazo, el botón dice «Enviar solicitud» y el grupo queda pendiente aunque lo envíe el Equipo. En 4, aprobado, el tipo no aparece.

**Roto se ve así:** No hay opción «Ayuntamiento» en un pueblo sin él; aparece habiendo uno pendiente o aprobado; la foto se pierde; o el del Equipo se aprueba solo.
