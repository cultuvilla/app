---
verifier: agent
accounts: any
platform: any
data: seed
source: "refactor/one-search-fold"
---
# Las búsquedas encuentran nombres con tilde aunque se escriban sin ella

**Preparación:** Una cuenta con pueblo activo en los datos sembrados, con algún evento, noticia, pueblo o lugar cuyo nombre lleve tilde o eñe (por ejemplo «Música», «Ávila», «Peña»).

**Pasos:**
1. En Explora, abre la búsqueda y escribe una palabra de un título con tilde, sin la tilde y en minúsculas (p. ej. «musica»). Repite en la pestaña de noticias.
2. En Explora, abre el filtro de pueblo y busca un pueblo con tilde escribiéndolo sin ella.
3. En un grupo, abre el filtro de tareas y busca igual una tarea o persona con tilde.
4. Escribe una noticia y teclea «@» seguido del nombre de un lugar o pueblo con tilde, sin la tilde.
5. Como control, en el selector de país del teléfono escribe «peru»: debe seguir saliendo «Perú».

**Esperado:** En cada caso aparece el elemento con tilde, igual que si se hubiera escrito con ella o con mayúsculas; lo que no coincide sigue sin salir. La búsqueda vacía lo muestra todo.

**Roto se ve así:** Escribir sin tilde no encuentra nada (o muestra «no hay resultados») y con la tilde sí; o la búsqueda de socios, cuotas, cosateca o acuerdos deja de encontrar lo que encontraba antes.
