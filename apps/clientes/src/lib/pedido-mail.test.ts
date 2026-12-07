import { describe, expect, it } from "vitest";
import { REGISTRO, infracciones } from "@/test/registro-usted";
import { armarMailPedido, armarMailPedidoOperador, destinoAvisoOperador } from "./pedido-mail";
import { avisoDelCobro } from "./pedido-avisos";

// Tienda genérica (usted): los textos de siempre. La de vos, en «armarMailPedido en vos».
const base = {
  registro: "usted" as const,
  numero: "PED-00000042",
  contactoNombre: "Ana <b>",
  comercio: "Tienda <Demo>",
  pedidosUrl: "https://tienda.cliente.example/mi-cuenta/pedidos",
};

describe("armarMailPedido con envío por zona", () => {
  const datos = { ...base, aviso: "recibido" as const, lineas: [{ nombre: "Lámpara", cantidad: 1 }], total: 16600, entrega: "Envío a domicilio", pago: "Transferencia bancaria" };

  it("con costo de envío muestra la línea Envío antes del total", () => {
    const m = armarMailPedido({ ...datos, costoEnvio: 4500 });
    expect(m.html).toContain("Envío");
    expect(m.text).toMatch(/Envío: .*4\.500[\s\S]*Total:/);
  });

  it("sin costo (o 0) no hay línea Envío: el mail es el de siempre", () => {
    const m = armarMailPedido({ ...datos, costoEnvio: 0 });
    expect(m.text).not.toContain("Envío: ");
    expect(armarMailPedido(datos).text).toBe(m.text);
  });
});

describe("armarMailPedido", () => {
  it("recibido: asunto, saludo escapado, resumen y botón", () => {
    const m = armarMailPedido({
      ...base,
      aviso: "recibido",
      lineas: [{ nombre: "Lámpara <LED>", cantidad: 2 }],
      total: 12100,
      entrega: "Envío a domicilio",
      pago: "Transferencia bancaria",
    });
    expect(m.subject).toBe("Tienda <Demo> — Pedido PED-00000042 recibido");
    expect(m.html).toContain("Hola, Ana &lt;b&gt;:");
    expect(m.html).toContain("Lámpara &lt;LED&gt;");
    expect(m.html).not.toContain("<LED>");
    expect(m.html).toContain('href="https://tienda.cliente.example/mi-cuenta/pedidos"');
    expect(m.text).toContain("- Lámpara <LED> × 2");
    expect(m.text).toContain("Pago: Transferencia bancaria");
    expect(m.text).not.toContain("todavía no completó el pago");
    expect(m.text).not.toContain("se está procesando");
  });

  it("recibido ya no lleva el párrafo del pago en proceso", () => {
    const m = armarMailPedido({ ...base, aviso: "recibido" });
    expect(m.text).not.toContain("Si ya realizó el pago");
    expect(m.text).not.toContain("Si todavía no lo completó");
  });

  it("recibido de una cuenta corriente: informa con qué medio paga, sin cobro", () => {
    const m = armarMailPedido({ ...base, aviso: "recibido", pago: "Efectivo o cheque", pagoCuentaCorriente: true });
    expect(m.text).toContain("Pagará con Efectivo o cheque.");
    expect(m.text).not.toContain("completó el pago");
    expect(m.html).toContain("Pagará con Efectivo o cheque.");
    expect(infracciones(m.text, REGISTRO)).toEqual([]);
  });

  it("recibido sin la marca de cuenta corriente no cambia", () => {
    const m = armarMailPedido({ ...base, aviso: "recibido", pago: "Efectivo o cheque" });
    expect(m.text).not.toContain("Pagará con");
  });

  it("pago recibido: confirma pedido y pago, con el detalle del pedido", () => {
    const ok = armarMailPedido({
      ...base,
      aviso: "pago_recibido",
      lineas: [{ nombre: "X", cantidad: 1 }],
      total: 100,
      entrega: "Retiro en local",
      pago: "Mercado Pago",
    });
    expect(ok.subject).toBe("Tienda <Demo> — Pedido PED-00000042 con pago aprobado");
    expect(ok.text).toContain("¡Gracias por su compra!");
    expect(ok.text).toContain("- X × 1");
    expect(ok.text).toContain("Pago: Mercado Pago");
    expect(ok.html).toContain("Ver mis pedidos");
  });

  it("pago recibido en cuotas sin interés: el medio con las cuotas que cobró el procesador", () => {
    const m = armarMailPedido({
      ...base,
      aviso: "pago_recibido",
      lineas: [{ nombre: "Lámpara", cantidad: 1 }],
      total: 83767.62,
      pago: "Mercado Pago",
      pagado: { total: 83767.62, cuotas: 12 },
    });
    const t = m.text.replace(/\s/g, " ");
    expect(t).toMatch(/Total: \$ ?83\.767,62/);
    expect(t).toMatch(/Pago: Mercado Pago, 12 cuotas de \$ ?6\.980,64\n?/);
    expect(t).not.toContain("total pagado");
    expect(m.html.replace(/\s/g, " ")).toMatch(/Mercado Pago, 12 cuotas de \$ ?6\.980,64/);
    expect(infracciones(m.text, REGISTRO)).toEqual([]);
  });

  it("pago recibido en cuotas con interés: el total del pedido a 1 pago y, en el pago, lo que pagó", () => {
    const m = armarMailPedido({
      ...base,
      aviso: "pago_recibido",
      lineas: [{ nombre: "Lámpara", cantidad: 1 }],
      total: 50000,
      pago: "Mercado Pago",
      pagado: { total: 66000, cuotas: 6 },
    });
    const t = m.text.replace(/\s/g, " ");
    expect(t).toMatch(/Total: \$ ?50\.000/);
    expect(t).toMatch(/Pago: Mercado Pago, 6 cuotas de \$ ?11\.000,00 \(total pagado \$ ?66\.000,00\)/);
    expect(infracciones(m.text, REGISTRO)).toEqual([]);
  });

  it("en 1 pago, el medio solo", () => {
    const m = armarMailPedido({
      ...base,
      aviso: "pago_recibido",
      lineas: [{ nombre: "L", cantidad: 1 }],
      total: 54000,
      pago: "Mercado Pago",
      pagado: { total: 54000, cuotas: 1 },
    });
    expect(m.text).toContain("Pago: Mercado Pago\n");
    expect(m.text).not.toContain("cuotas");
  });

  it("pago rechazado: sin resumen, con enlace para reintentar el pago", () => {
    const mal = armarMailPedido({
      ...base,
      aviso: "pago_rechazado",
      lineas: [{ nombre: "X", cantidad: 1 }],
      checkoutUrl: "https://tienda.cliente.example/checkout",
    });
    expect(mal.subject).toContain("pago no procesado");
    expect(mal.text).toContain("no se le cobró");
    expect(mal.text).toContain("elegir otro medio de pago");
    expect(mal.text).not.toContain("- X");
    expect(mal.html).toContain('href="https://tienda.cliente.example/checkout"');
    expect(mal.html).toContain("Reintentar el pago");
    expect(mal.text).toContain("Reintentar el pago: https://tienda.cliente.example/checkout");
  });

  it("pago rechazado sin checkoutUrl cae al botón de Mis pedidos", () => {
    const mal = armarMailPedido({ ...base, aviso: "pago_rechazado" });
    expect(mal.html).not.toContain("Reintentar el pago</a>");
    expect(mal.html).toContain("Ver mis pedidos");
  });

  it("sin link no lleva botón, y el asunto va en una línea", () => {
    const m = armarMailPedido({ ...base, aviso: "pago_recibido", pedidosUrl: null, comercio: "A\r\nBcc: x@cliente.example" });
    expect(m.html).not.toContain("Ver mis pedidos");
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  it("documento HTML completo (layout común) y pie con el comercio, el sitio y el aviso de automático", () => {
    const m = armarMailPedido({ ...base, aviso: "pago_recibido", sitioUrl: "https://tienda.cliente.example" });
    expect(m.html).toContain("<!DOCTYPE html>");
    expect(m.html).toContain('<meta charset="utf-8">');
    expect(m.html).toContain('href="https://tienda.cliente.example"');
    expect(m.html).toContain("Este es un mensaje automático.");
    expect(m.text).toContain("Tienda <Demo> · https://tienda.cliente.example");
    expect(m.text).toContain("Este es un mensaje automático.");
  });

  it("en usted: sin voseo ni tuteo", () => {
    const m = armarMailPedido({
      ...base,
      aviso: "recibido",
      lineas: [{ nombre: "Lámpara", cantidad: 1 }],
    });
    const ok = armarMailPedido({ ...base, aviso: "pago_recibido", lineas: [{ nombre: "Lámpara", cantidad: 1 }] });
    const mal = armarMailPedido({ ...base, aviso: "pago_rechazado", checkoutUrl: "https://tienda.cliente.example/checkout" });
    for (const parte of [m.subject, m.html, m.text, ok.subject, ok.html, ok.text, mal.subject, mal.html, mal.text]) {
      expect(infracciones(parte, REGISTRO)).toEqual([]);
    }
  });
});

describe("avisoDelCobro", () => {
  it("avisa sólo cuando cambia el pago del pedido", () => {
    expect(avisoDelCobro("pendiente", "pagado", false)).toBe("pago_recibido");
    expect(avisoDelCobro("pendiente", "fallido", false)).toBe("pago_rechazado");
    expect(avisoDelCobro("fallido", "fallido", false)).toBeNull();
    expect(avisoDelCobro("pagado", "pagado", false)).toBeNull();
    expect(avisoDelCobro("fallido", "pendiente", false)).toBeNull();
  });

  it("una reversión no se avisa", () => {
    expect(avisoDelCobro("pagado", "fallido", true)).toBeNull();
  });
});

describe("armarMailPedido: contacto del pedido a confirmar", () => {
  const contacto = { mensaje: "Nos comunicaremos dentro de las 24 horas hábiles." };

  it("recibido: incluye el plazo, sin botón de WhatsApp", () => {
    const m = armarMailPedido({ ...base, aviso: "recibido", contacto });
    expect(m.html).toContain(contacto.mensaje);
    expect(m.text).toContain(contacto.mensaje);
    expect(m.html).not.toContain("wa.me");
    expect(m.html).not.toContain("WhatsApp");
    expect(m.text).not.toContain("WhatsApp");
  });

  it("recibido por transferencia: sin plazo de contacto (ya lleva los datos para transferir)", () => {
    const m = armarMailPedido({ ...base, aviso: "recibido", contacto, transferencia: { cuenta: null } });
    expect(m.html).not.toContain(contacto.mensaje);
  });

  it("pago recibido lleva el contacto; el rechazo no", () => {
    expect(armarMailPedido({ ...base, aviso: "pago_recibido", contacto }).html).toContain(contacto.mensaje);
    expect(armarMailPedido({ ...base, aviso: "pago_rechazado", contacto }).html).not.toContain(contacto.mensaje);
  });

  it("sin contacto (flag apagado) el mail queda como siempre", () => {
    const m = armarMailPedido({ ...base, aviso: "recibido" });
    expect(m.text).not.toContain("Nos comunicaremos");
  });
});

describe("destinoAvisoOperador", () => {
  it("prefiere el email de la sucursal", () => {
    expect(destinoAvisoOperador("local@tienda.cliente.example", "pagos@tienda.cliente.example")).toBe(
      "local@tienda.cliente.example",
    );
  });
  it("sin email de sucursal cae al de comprobantes de la empresa", () => {
    expect(destinoAvisoOperador(null, " pagos@tienda.cliente.example ")).toBe("pagos@tienda.cliente.example");
    expect(destinoAvisoOperador("no es un mail", "pagos@tienda.cliente.example")).toBe("pagos@tienda.cliente.example");
  });
  it("sin ninguno válido, null", () => {
    expect(destinoAvisoOperador("", "")).toBeNull();
    expect(destinoAvisoOperador(null, undefined)).toBeNull();
  });
});

describe("armarMailPedidoOperador", () => {
  const op = {
    numero: "PED-00000042",
    comercio: "Tienda <Demo>",
    sucursal: "Sucursal <Centro>",
    contactoNombre: "Ana <b>",
    contactoTelefono: "3757 400000",
    clienteEmail: "ana@cliente.example",
    lineas: [{ nombre: "Lámpara <LED>", cantidad: 2 }],
    total: 12100,
    entrega: "Envío a domicilio",
    pago: "Transferencia bancaria",
    pedidoUrl: "https://admin.plataforma.example/admin/pedidos/abc",
  };

  it("pago en cuotas: el medio con las cuotas que cobró el procesador", () => {
    const m = armarMailPedidoOperador({
      numero: "PED-00000042",
      comercio: "Tienda",
      contactoNombre: "Ana",
      contactoTelefono: "11",
      lineas: [{ nombre: "L", cantidad: 1 }],
      total: 50000,
      pago: "Mercado Pago",
      pagado: { total: 66000, cuotas: 6 },
    });
    expect(m.text.replace(/\s/g, " ")).toMatch(/Mercado Pago, 6 cuotas de \$ ?11\.000,00 \(total pagado \$ ?66\.000,00\)/);
  });

  it("cambio de medio: asunto y título propios, con el medio anterior y el nuevo", () => {
    const m = armarMailPedidoOperador({ ...op, pago: "Mercado Pago", medioAnterior: "Transferencia" });
    expect(m.subject).toBe("Tienda <Demo> — Pedido PED-00000042: cambió el medio de pago");
    expect(m.html).toContain("Cambió el medio de pago");
    expect(m.text).toContain("cambió el medio de pago de Transferencia a Mercado Pago");
    expect(m.html).not.toContain("Nuevo pedido");
  });

  it("asunto, datos del comprador escapados y botón al tablero", () => {
    const m = armarMailPedidoOperador(op);
    expect(m.subject).toBe("Tienda <Demo> — Nuevo pedido PED-00000042");
    expect(m.html).toContain("Ana &lt;b&gt;");
    expect(m.html).toContain("Lámpara &lt;LED&gt;");
    expect(m.html).not.toContain("<LED>");
    expect(m.html).toContain("Sucursal &lt;Centro&gt;");
    expect(m.html).toContain('href="https://admin.plataforma.example/admin/pedidos/abc"');
    expect(m.text).toContain("- Lámpara <LED> × 2");
    expect(m.text).toContain("Teléfono: 3757 400000");
    expect(m.text).toContain("Email: ana@cliente.example");
    expect(m.text).toContain("Ver el pedido: https://admin.plataforma.example/admin/pedidos/abc");
  });

  it("sin link al tablero no lleva botón", () => {
    const m = armarMailPedidoOperador({ ...op, pedidoUrl: null });
    expect(m.html).not.toContain("Ver el pedido");
    expect(m.text).not.toContain("Ver el pedido");
  });

  it("copy en usted", () => {
    const m = armarMailPedidoOperador(op);
    expect(infracciones(m.text, REGISTRO)).toEqual([]);
  });
});

describe("venta sin stock: pedido a confirmar y texto por línea", () => {
  const BASE = base;

  it("mail recibido a confirmar: sin cobro y con el texto por línea", () => {
    const m = armarMailPedido({ ...BASE, aviso: "recibido", aConfirmar: true, lineas: [{ nombre: "Panel", cantidad: 2, aPedido: "A pedido" }] });
    expect(m.text).toContain("no se realizó ningún cobro");
    expect(m.text).toContain(
      "Registramos su pedido. Quedó a confirmar y no se realizó ningún cobro: nos comunicaremos con usted para confirmarlo. Le avisaremos por este medio cada vez que avance.",
    );
    expect(m.text).toContain("- Panel × 2 (A pedido)");
    expect(m.html).toContain("A pedido");
    expect(infracciones(m.text, REGISTRO)).toEqual([]);
  });

  it("mail sin modalidad: igual que hoy (snapshot del texto)", () => {
    const datos = { ...BASE, aviso: "recibido" as const, lineas: [{ nombre: "Panel", cantidad: 2 }], total: 100, pago: "A coordinar" };
    const hoy = armarMailPedido(datos);
    expect(armarMailPedido({ ...datos, aConfirmar: false })).toEqual(hoy);
    expect(hoy.text).toContain("Registramos su pedido. Le avisaremos por este medio cada vez que avance.");
    expect(hoy.text).toContain("- Panel × 2\n");
    expect(hoy.text).not.toContain("ningún cobro");
  });

  it("el texto de la línea va escapado en el HTML, bajo el nombre", () => {
    const m = armarMailPedido({ ...BASE, aviso: "recibido", lineas: [{ nombre: "Panel", cantidad: 1, aPedido: "Modalidad <48 h>" }] });
    expect(m.html).toContain("Modalidad &lt;48 h&gt;");
    expect(m.html).not.toContain("<48 h>");
    expect(m.html.indexOf("Panel")).toBeLessThan(m.html.indexOf("Modalidad &lt;48 h&gt;"));
  });

  it("al local: la línea a pedido lleva su texto", () => {
    const m = armarMailPedidoOperador({
      numero: "PED-00000042",
      comercio: "Tienda Demo",
      contactoNombre: "Ana",
      contactoTelefono: "3757 400000",
      lineas: [
        { nombre: "Panel", cantidad: 2, aPedido: "A pedido" },
        { nombre: "Lámpara", cantidad: 1 },
      ],
      total: 100,
    });
    expect(m.text).toContain("- Panel × 2 (A pedido)");
    expect(m.text).toContain("- Lámpara × 1\n");
    expect(m.html).toContain("A pedido");
  });
});

describe("cupón en los mails", () => {
  const cupon = { texto: "Cupón LUZ-7KQ2M (10 %)", descuento: 2420 };
  it("recibido y pago recibido: la línea del cupón antes del total, en HTML y en texto", () => {
    const m = armarMailPedido({ ...base, aviso: "recibido", lineas: [{ nombre: "Lámpara", cantidad: 2 }], total: 21780, cupon });
    expect(m.html).toContain("Cupón LUZ-7KQ2M (10 %)");
    expect(m.html).toContain("−");
    expect(m.text).toMatch(/Cupón LUZ-7KQ2M \(10 %\): −\$\s?2\.420/);
    expect(m.text.indexOf("Cupón LUZ-7KQ2M")).toBeLessThan(m.text.indexOf("Total:"));
  });
  it("sin cupón el resumen queda igual que antes", () => {
    const d = { ...base, aviso: "recibido" as const, lineas: [{ nombre: "Lámpara", cantidad: 2 }], total: 12100 };
    expect(armarMailPedido({ ...d, cupon: null })).toEqual(armarMailPedido(d));
  });
  it("al local: la línea del cupón", () => {
    const m = armarMailPedidoOperador({ numero: "PED-1", comercio: "Tienda", contactoNombre: "Ana", contactoTelefono: "1", lineas: [{ nombre: "x", cantidad: 1 }], total: 900, cupon });
    expect(m.html).toContain("Cupón LUZ-7KQ2M (10 %)");
    expect(m.text).toContain("Cupón LUZ-7KQ2M (10 %)");
  });
});

describe("armarMailPedido en vos (Luz Atlántica)", () => {
  const vos = { ...base, registro: "vos" as const };

  it("recibido: título, bajada y asunto neutro", () => {
    const m = armarMailPedido({ ...vos, aviso: "recibido" });
    expect(m.subject).toBe("Tienda <Demo> — Pedido PED-00000042 recibido");
    expect(m.html).toContain("Recibimos tu pedido");
    expect(m.text).toContain("Registramos tu pedido. Te avisamos por este medio cada vez que avance.");
  });

  it("cuenta corriente: «Vas a pagar con»", () => {
    const m = armarMailPedido({ ...vos, aviso: "recibido", pago: "Efectivo o cheque", pagoCuentaCorriente: true });
    expect(m.text).toContain("Registramos tu pedido. Vas a pagar con Efectivo o cheque. Te avisamos por este medio");
  });

  it("pago aprobado, rechazado y pendiente", () => {
    expect(armarMailPedido({ ...vos, aviso: "pago_recibido" }).text).toContain("¡Gracias por tu compra!");
    expect(armarMailPedido({ ...vos, aviso: "pago_recibido" }).text).toContain("Tu pago está aprobado y tu pedido quedó registrado.");
    const mal = armarMailPedido({ ...vos, aviso: "pago_rechazado" });
    expect(mal.text).toContain("No pudimos procesar tu pago");
    expect(mal.text).toContain("no se te cobró. Podés reintentar el pago");
    const pendiente = armarMailPedido({ ...vos, aviso: "pago_pendiente", pagarUrl: "https://tienda.cliente.example/pagar/x" });
    expect(pendiente.text).toContain("Tu pedido está pendiente de pago");
    expect(pendiente.text).toContain("Pagar tu pedido: https://tienda.cliente.example/pagar/x");
  });

  it("ningún texto de usted en los cuatro avisos", () => {
    for (const aviso of ["recibido", "pago_recibido", "pago_rechazado", "pago_pendiente"] as const) {
      const m = armarMailPedido({ ...vos, aviso, aConfirmar: aviso === "recibido", transferencia: { cuenta: null } });
      expect(`${m.html}${m.text}`).not.toMatch(/\b(su|sus|usted)\b|Le avisaremos|Cree su/i);
    }
  });
});
