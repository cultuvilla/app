---
verifier: agent
accounts: any
platform: any
data: seed
source: "feat/wrapped-other-years"
---
# El inicio de tu pueblo pregunta por el pueblo de tus personas a cargo

**Preparación:** Una cuenta que sea integrante de un pueblo sembrado. Desde Perfil → «Personas a tu cargo» → Añadir, crea dos personas vivas sin elegir pueblo (por ejemplo «Lucía» y «Pablo»).

**Pasos:**
1. Abre el inicio de tu pueblo.
2. Pulsa «Ahora no», sal del pueblo y vuelve a entrar.
3. Borra los datos de la app o usa otra cuenta con una persona sin pueblo, abre el inicio de su pueblo y pulsa «Sí, son de …».
4. Abre la gente del pueblo.
5. Abre el inicio de un pueblo del que no eres integrante ni es tu pueblo activo.

**Esperado:** En el paso 1 sale una tarjeta «¿Lucía y Pablo son de {pueblo}?» con «Sí, son de {pueblo}» y «Ahora no» (con una sola persona: «¿Lucía es de {pueblo}?»). «Ahora no» la quita y no vuelve en ese pueblo. «Sí» la quita y las dos personas salen en la gente del pueblo y, al abrir su ficha, tienen ese pueblo. En un pueblo que no es el tuyo no sale nada. Nunca pregunta por personas fallecidas ni por quien tiene cuenta propia.

**Roto se ve así:** La tarjeta sale en un pueblo ajeno, vuelve tras «Ahora no», pregunta por un fallecido o por ti mismo, o tras «Sí» las personas siguen sin pueblo.
