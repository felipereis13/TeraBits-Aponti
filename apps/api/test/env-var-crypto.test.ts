import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EnvVarCrypto } from "../src/modules/env-vars/env-var-crypto.js";

const crypto = new EnvVarCrypto(randomBytes(32));

describe("Cifra de variáveis", () => {
  it("recupera o valor com o mesmo projeto e chave e renova o IV a cada gravação", () => {
    const projectId = randomUUID();
    const value = "valor de teste com acentuação";
    const encrypted = crypto.encrypt(projectId, "API_KEY", value);
    expect(crypto.decrypt(projectId, "API_KEY", encrypted)).toBe(value);
    expect(crypto.encrypt(projectId, "API_KEY", value).iv).not.toEqual(encrypted.iv);
  });

  it("rejeita um authTag adulterado", () => {
    const projectId = randomUUID();
    const encrypted = crypto.encrypt(projectId, "API_KEY", "valor");
    const authTag = Uint8Array.from(encrypted.authTag);
    authTag[0] ^= 1;
    expect(() => crypto.decrypt(projectId, "API_KEY", { ...encrypted, authTag })).toThrow();
  });

  it("rejeita a troca do valor cifrado, IV e tag entre chaves ou projetos", () => {
    const projectId = randomUUID();
    const encrypted = crypto.encrypt(projectId, "API_KEY", "valor");
    expect(() => crypto.decrypt(projectId, "DATABASE_KEY", encrypted)).toThrow();
    expect(() => crypto.decrypt(randomUUID(), "API_KEY", encrypted)).toThrow();
  });
});
