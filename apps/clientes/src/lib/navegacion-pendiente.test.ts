import { describe, expect, it, vi } from "vitest";
import { crearRegistro, esClicSimple, esDestinoCatalogo } from "./navegacion-pendiente";

describe("crearRegistro", () => {
  it("arranca sin navegaciones pendientes", () => {
    expect(crearRegistro().leer()).toEqual({ activo: false, destino: null });
  });

  it("una navegación iniciada queda activa con su destino y se apaga al terminar", () => {
    const r = crearRegistro();
    r.iniciar("a", "/catalogo?q=x");
    expect(r.leer()).toEqual({ activo: true, destino: "/catalogo?q=x" });
    r.terminar("a");
    expect(r.leer()).toEqual({ activo: false, destino: null });
  });

  it("con dos en curso, terminar una deja la otra (y su destino)", () => {
    const r = crearRegistro();
    r.iniciar("a", "/catalogo?pagina=2");
    r.iniciar("b", "/producto/3");
    r.terminar("b");
    expect(r.leer()).toEqual({ activo: true, destino: "/catalogo?pagina=2" });
  });

  it("el destino es el de la última iniciada", () => {
    const r = crearRegistro();
    r.iniciar("a", "/catalogo");
    r.iniciar("b", "/buscar?q=led");
    expect(r.leer().destino).toBe("/buscar?q=led");
  });

  it("terminar un id desconocido no rompe ni avisa", () => {
    const r = crearRegistro();
    const fn = vi.fn();
    r.suscribir(fn);
    r.terminar("nadie");
    expect(r.leer()).toEqual({ activo: false, destino: null });
    expect(fn).not.toHaveBeenCalled();
  });

  it("avisa a los suscriptores en cada cambio y deja de avisar al desuscribirse", () => {
    const r = crearRegistro();
    const fn = vi.fn();
    const salir = r.suscribir(fn);
    r.iniciar("a", "/catalogo");
    r.terminar("a");
    expect(fn).toHaveBeenCalledTimes(2);
    salir();
    r.iniciar("b", "/catalogo");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("leer devuelve la misma referencia mientras no cambia (useSyncExternalStore)", () => {
    const r = crearRegistro();
    r.iniciar("a", "/catalogo");
    expect(r.leer()).toBe(r.leer());
  });
});

describe("esDestinoCatalogo", () => {
  it.each([
    ["/catalogo", true],
    ["/catalogo?pagina=2", true],
    ["/buscar?q=reflector", true],
    ["/marcas/led-premium?linea=x", true],
    ["/producto/3", false],
    ["/", false],
    ["/carrito", false],
    ["/catalogos-viejos", false],
  ])("%s → %s", (href, esperado) => {
    expect(esDestinoCatalogo(href)).toBe(esperado);
  });

  it("acepta URLs absolutas del mismo sitio", () => {
    expect(esDestinoCatalogo("https://tienda.example/catalogo?q=a")).toBe(true);
  });
});

describe("esClicSimple", () => {
  const clic = (extra: Partial<Parameters<typeof esClicSimple>[0]> = {}) => ({
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...extra,
  });

  it("botón principal sin teclas: lo maneja la página", () => {
    expect(esClicSimple(clic())).toBe(true);
  });

  it.each([
    ["metaKey", { metaKey: true }],
    ["ctrlKey", { ctrlKey: true }],
    ["shiftKey", { shiftKey: true }],
    ["altKey", { altKey: true }],
    ["botón del medio", { button: 1 }],
    ["ya prevenido", { defaultPrevented: true }],
  ])("%s: lo maneja el navegador (pestaña nueva, etc.)", (_, extra) => {
    expect(esClicSimple(clic(extra))).toBe(false);
  });
});
