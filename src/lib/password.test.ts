import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/password";

describe("password (scrypt)", () => {
  it("genera hashes con sal aleatoria y formato scrypt$salt$hash", async () => {
    const first = await hashPassword("contraseña-segura");
    const second = await hashPassword("contraseña-segura");
    expect(first).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(second).not.toBe(first);
    expect(await verifyPassword("contraseña-segura", first)).toBe(true);
    expect(await verifyPassword("contraseña-segura", second)).toBe(true);
  });

  it("rechaza contraseñas incorrectas, unicode no normalizado y hashes mal formados", async () => {
    const stored = await hashPassword("clave-ñ-áéí");
    expect(await verifyPassword("otra-clave", stored)).toBe(false);
    // NFD y NFC se normalizan a la misma forma NFKC
    expect(await verifyPassword("clave-n\u0303-a\u0301e\u0301i\u0301", stored)).toBe(true);

    for (const malformed of [
      "",
      "plain",
      "scrypt$abc$def",
      `bcrypt$${"00".repeat(16)}$${"00".repeat(64)}`,
      `scrypt$${"00".repeat(16)}$${"00".repeat(10)}`,
      `scrypt$${"zz".repeat(16)}$${"00".repeat(64)}`,
    ]) {
      expect(await verifyPassword("clave-ñ-áéí", malformed)).toBe(false);
    }
  });
});
