---
verifier: agent
accounts: any
platform: any
data: seed
source: "feat/wrapped-other-years"
---
# El inicio del pueblo lista las fiestas de otros años

**Preparación:** Un pueblo con el resumen de fiestas publicado de dos años o más (en dev, genera y publica dos años desde `/<pueblo>/resumen`), y otro con un solo año publicado.

**Pasos:**
1. Abre el inicio del pueblo con varios años y baja hasta el final.
2. Pulsa una fila de «Fiestas de otros años».
3. Vuelve y abre el inicio del pueblo con un solo año.

**Esperado:** Bajo el botón «Resumen Fiestas {año más reciente}» aparece «Fiestas de otros años», más discreto, con una fila por cada año anterior («Fiestas 2025»…), del más nuevo al más viejo, sin repetir el año del botón. Cada fila abre la historia de ese año. En el pueblo con un solo año solo está el botón, sin la lista.

**Roto se ve así:** La lista repite el año del botón, sale con un solo año, aparece un borrador sin publicar, o una fila abre otro año.
