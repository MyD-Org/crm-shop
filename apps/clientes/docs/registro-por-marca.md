# Registro por marca: vos o usted

Cada tienda elige cómo les habla a sus clientes. La tienda de la base "central" (Luz Atlántica)
trata de **vos**; una tienda genérica (otra empresa, como Avantec) sigue de **usted**. Lo elige el
comercio en CRM › Tienda online › Marca › «Trato con los clientes» (`shop_marca.registro`); sin
elección vale el de la base (`registroPorDefecto`, `lib/registro.ts`).

## Las tres formas de escribir un texto

1. **Neutro (preferido).** Sin imperativo de segunda persona ni posesivo: sirve igual a las dos
   marcas y no hay que mantener dos versiones.
   - Botones en infinitivo: «Agregar al carrito», «Iniciar compra», «Ver carrito».
   - Frases impersonales o descriptivas: «Retiro hoy en el local», «Envío gratis desde $ 80.000»,
     «Sin stock por ahora», «Se alcanzó el límite».
2. **Con trato:** las dos versiones juntas, **usted primero y vos después**, en el mismo llamado.
   - Cliente: `const r = useRegistro();` (de `components/MarcaProvider`) y luego
     `r("Ingrese su email", "Ingresá tu email")`.
   - Servidor, mails y funciones puras: `const r = textosDe(marca.registro);` y el mismo `r(…)`.
     Si la función no recibe la marca, recibe el `registro` (o la `r`) como parámetro: el
     registro NUNCA se adivina dentro de un módulo puro.
   - Objetos de textos: `{ usted: "Su carrito", vos: "Tu carrito" }` y `elegirRegistro(reg, …)`.
3. **Nunca un voseo suelto.** La guarda `sin-voseo` (`src/test/registro-usted.ts`) sólo lo acepta
   dentro de `r(…)`, `elegirRegistro(…)` o como valor de una clave `vos:`.

La versión de **usted** de un texto que ya existía queda **exactamente igual** a como estaba (las
tiendas de usted no cambian). Sólo se agrega la de vos, o se pasa el texto a neutro si queda mejor.

## Tono de vos

Rioplatense, cercano y profesional, como un buen vendedor de mostrador:

- Imperativos con tilde: «Ingresá», «Elegí», «Revisá», «Probá de nuevo», «Escribinos»,
  «Retirá», «Sumá», «Contanos».
- Posesivos y objetos: «tu», «tus», «te». Presente: «podés», «tenés», «querés», «necesitás».
- Sin coloquialismos fuertes («che», «dale», «re»), sin diminutivos de más, sin emojis, sin
  signos de exclamación en serie.
- Más corto que la versión de usted cuando se puede: «Te faltan $ 12.300 para el envío gratis».

| Usted | Vos |
| --- | --- |
| Ingrese su email | Ingresá tu email |
| Revise los datos e inténtelo de nuevo | Revisá los datos y probá de nuevo |
| Le enviamos un email | Te mandamos un email |
| Su pedido fue confirmado | Tu pedido está confirmado |
| Consulte por WhatsApp | Consultanos por WhatsApp |
| Visítenos en el local | Vení al local |
| ¿Necesita ayuda? | ¿Necesitás ayuda? |

## Dónde no aplica

- El editor de la home y las pantallas internas (consola, `/editar-paginas`): neutro o usted.
- El CRM: siempre usted.
- Textos que cargan los comercios (títulos de la home, descripciones): los escribe cada uno.
