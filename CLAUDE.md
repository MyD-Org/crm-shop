@AGENTS.md

## Registro de textos de UI

**Admin (CRM, `apps/admin`)**: todo texto visible —backoffice, portal, plantillas de WhatsApp
internas y los mensajes de error de sus API— va en **español formal de usted**.

- Imperativos: "Seleccione", "Ingrese", "Inténtelo" (con tilde), "Indique", "Cancele".
- Posesivos y objetos: "su/sus", "le", "usted". Nunca "tu/tus", "te", "vos".
- Sin coloquialismos ("Ojo", "Che", "dale", "probá").
- Botones en infinitivo neutro ("Guardar", "Cerrar", "Descargar") están bien.
- Comentarios de código y documentación interna quedan fuera de esta regla.

**Shop (`apps/clientes`) y sus mails: registro por marca.** Cada tienda elige cómo les habla a
sus clientes (`shop_marca.registro`, «Trato con los clientes» en CRM › Tienda online; sin
elección: vos en la base "central", usted en una "generica"). Guía completa con ejemplos:
`apps/clientes/docs/registro-por-marca.md`.

- Preferir el texto **neutro**, sin trato, que sirve igual a todas las marcas: "Agregar al
  carrito", "Retiro hoy en el local", "Envío gratis desde $ 80.000", "Se alcanzó el límite".
- Cuando el trato importa, las **dos versiones juntas**, usted primero y vos después, en el mismo
  llamado: `r("Ingrese su email", "Ingresá tu email")` (`useRegistro()` en el cliente,
  `textosDe(marca.registro)` en el servidor y los mails; `lib/registro.ts`).
- Vos rioplatense, cercano y profesional: sin coloquialismos fuertes ("che", "dale"), sin
  diminutivos de más ni emojis. Usted: el de la regla del admin.
- Las guardas `sin-voseo` aceptan el voseo sólo dentro de `r(…)` / `elegirRegistro(…)` o una
  clave `vos:`; un voseo suelto le hablaría de vos a una tienda que trata de usted.
- El editor de la home (`components/home/editores/**`) es una herramienta interna: neutro o usted.

**Excepción: el asistente vendedor del chat del Shop.** Los mensajes que genera el agente
tratan de **vos** (rioplatense), con tono cercano y profesional: sin coloquialismos fuertes
("che", "dale"), sin diminutivos de más ni emojis. Esos mensajes salen del prompt del agente en
ai-api, no del código de este repo. La UI del widget del chat y de sus cards (`chat-ia-textos.ts`)
va en **registro neutro** (infinitivos y frases impersonales: "Agregar al carrito", "Se alcanzó el
límite de mensajes de hoy"). Decisión: platform ADR 0014 y spec del asistente vendedor v1.
