---
verifier: agent
accounts: admin
platform: any
data: seed
source: develop (membership admin guards)
---
# Un grupo nunca se queda sin admin

**Preparación:** Una peña con un único admin (la cuenta de prueba) y al menos otro integrante.

**Pasos:**
1. En la peña, abre Integrantes → «Editar» e intenta quitar los permisos de admin a ese único admin desde otra cuenta de admin del pueblo (o con la cuenta de app admin).
2. Haz admin al otro integrante y repite el paso 1.
3. Con «Editar», elimina a un integrante que no sea admin.

**Esperado:** Paso 1: aparece «El grupo se quedaría sin admin. Haz admin antes a otro integrante.» y nada cambia. Paso 2: ahora sí se le quitan los permisos. Paso 3: el integrante desaparece de la lista.

**Roto se ve así:** el grupo se queda sin ningún admin; o «No autorizado» al quitar a un integrante siendo admin.
