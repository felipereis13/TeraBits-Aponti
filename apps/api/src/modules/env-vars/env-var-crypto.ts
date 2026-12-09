import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

type EncryptedValue = {
  valueEncrypted: Uint8Array;
  iv: Uint8Array;
  authTag: Uint8Array;
};

function associatedData(projectId: string, key: string) {
  return Buffer.from(JSON.stringify([projectId, key]), "utf8");
}

export function parseEnvVarMasterKey(value: string) {
  const decoded = Buffer.from(value, "base64");
  if (decoded.length !== 32 || decoded.toString("base64") !== value) {
    throw new Error("ENV_VAR_MASTER_KEY deve conter 32 bytes em Base64.");
  }
  return decoded;
}

export class EnvVarCrypto {
  constructor(private readonly masterKey: Uint8Array) {}

  encrypt(projectId: string, key: string, value: string): EncryptedValue {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.masterKey, iv, { authTagLength: 16 });
    cipher.setAAD(associatedData(projectId, key));
    return {
      valueEncrypted: Buffer.concat([cipher.update(value, "utf8"), cipher.final()]),
      iv,
      authTag: cipher.getAuthTag(),
    };
  }

  decrypt(projectId: string, key: string, encrypted: EncryptedValue) {
    const decipher = createDecipheriv("aes-256-gcm", this.masterKey, encrypted.iv, { authTagLength: 16 });
    decipher.setAAD(associatedData(projectId, key));
    decipher.setAuthTag(encrypted.authTag);
    return Buffer.concat([decipher.update(encrypted.valueEncrypted), decipher.final()]).toString("utf8");
  }
}
