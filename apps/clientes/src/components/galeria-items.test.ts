import { describe, expect, it } from "vitest";
import { armarItems, modoVideo, etiquetaVisor, reproduccionInicial } from "./galeria-items";

const fotos = [
  { url: "https://medios.cliente.example/a.jpg", w: 800 },
  { url: "https://medios.cliente.example/b.jpg", w: 800, alt: "B" },
];
const videos = [
  {
    id: "dQw4w9WgXcQ",
    embed: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    poster: "https://i.ytimg.com/vi/dQw4w9WgXcQ/oar2.jpg",
    posterRespaldo: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  },
];

describe("armarItems", () => {
  it("pone los videos después de las fotos", () => {
    const items = armarItems(fotos, videos);
    expect(items.map((i) => i.tipo)).toEqual(["foto", "foto", "video"]);
  });
  it("sin videos o sin fotos", () => {
    expect(armarItems(fotos).map((i) => i.tipo)).toEqual(["foto", "foto"]);
    expect(armarItems(undefined, videos).map((i) => i.tipo)).toEqual(["video"]);
    expect(armarItems()).toEqual([]);
  });
});

describe("reproduccionInicial", () => {
  const items = armarItems(fotos, videos);
  it("sólo reproduce si se pidió y el slide inicial es video", () => {
    expect(reproduccionInicial(items, 2, true)).toBe("dQw4w9WgXcQ");
    expect(reproduccionInicial(items, 2, false)).toBeNull();
    expect(reproduccionInicial(items, 0, true)).toBeNull();
  });
});

describe("modoVideo", () => {
  const items = armarItems(fotos, videos);
  it("el video del slide activo arranca solo y mudo", () => {
    expect(modoVideo(items[2], 2, 2, null, true)).toBe("mudo");
    expect(modoVideo(items[2], 2, 1, null, true)).toBe("poster"); // otro slide activo
    expect(modoVideo(items[0], 0, 0, null, true)).toBe("poster"); // foto
  });
  it("con play tocado suena; con menos movimiento espera el play", () => {
    expect(modoVideo(items[2], 2, 2, "dQw4w9WgXcQ", true)).toBe("sonido");
    expect(modoVideo(items[2], 2, 2, null, false)).toBe("poster");
    expect(modoVideo(items[2], 2, 2, "dQw4w9WgXcQ", false)).toBe("sonido");
    expect(modoVideo(items[2], 2, 1, "dQw4w9WgXcQ", true)).toBe("poster");
  });
});

describe("etiquetaVisor", () => {
  it("cuenta videos en el aria-label", () => {
    expect(etiquetaVisor(armarItems(fotos, videos), "Lámpara")).toBe("Fotos y videos de Lámpara");
    expect(etiquetaVisor(armarItems(fotos), "Lámpara")).toBe("Fotos de Lámpara");
  });
});
