- Fix: something saved on a weak connection no longer looks like it is on the
  server before it is. Its card and its page say «Pendiente de enviar» until the
  server confirms it, and the event form's button changes to «Esperando
  conexión…» when the save takes more than a few seconds. Leaving the form while
  the cartel is still uploading now asks first, since the cartel would be lost.
  **Migration:** none.
