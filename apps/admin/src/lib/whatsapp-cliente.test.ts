import { describe, expect, it } from "vitest"
import { whatsappClienteLink } from "./whatsapp-cliente"

describe("whatsappClienteLink", () => {
  it.each([
    ["1159769264", "https://wa.me/5491159769264"],
    ["11 5976-9264", "https://wa.me/5491159769264"],
    ["011 15 5976 9264", "https://wa.me/5491159769264"],
    ["2235762049", "https://wa.me/5492235762049"],
    ["0223 15 576 2049", "https://wa.me/5492235762049"],
    ["3757 15 41 2345", "https://wa.me/5493757412345"],
    ["+54 9 11 5976-9264", "https://wa.me/5491159769264"],
    ["+54 11 5976 9264", "https://wa.me/5491159769264"],
    ["5491159769264", "https://wa.me/5491159769264"],
    ["+598 99 123 456", "https://wa.me/59899123456"],
  ])("%s → %s", (tel, link) => {
    expect(whatsappClienteLink(tel)).toBe(link)
  })

  it.each([null, undefined, "", "sin teléfono", "4567", "123456789"])("%s → null", (tel) => {
    expect(whatsappClienteLink(tel)).toBeNull()
  })
})
