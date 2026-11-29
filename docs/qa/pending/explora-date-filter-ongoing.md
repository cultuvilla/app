---
verifier: agent
accounts: admin
platform: any
data: seed
source: "fix/explora-date-filter-ongoing"
---
# El filtro de fecha de Explora mantiene un evento que ya ha empezado

**Preparación:** Una cuenta que pueda crear eventos en un pueblo sembrado. Crea un evento de varios días que empezó ayer y acaba mañana («Fiesta en curso»), y otro de un solo día que acabó ayer («Ya pasado»).

**Pasos:**
1. Abre Explora → Eventos sin filtros y busca «Fiesta en curso».
2. Pulsa el filtro de fecha y elige «Hoy»; después «Esta semana» y «Este mes».
3. Con «Hoy» puesto, cambia la zona horaria del teléfono a una lejana (p. ej. Nueva York o Tokio) y vuelve a Explora.

**Esperado:** «Fiesta en curso» aparece sin filtros y con cada uno de los tres filtros de fecha, también con la otra zona horaria. «Ya pasado» no aparece en ninguno.

**Roto se ve así:** «Fiesta en curso» sale sin filtros pero desaparece al elegir «Hoy», «Esta semana» o «Este mes»; o la lista de «Hoy» cambia al mover la zona horaria del teléfono.
