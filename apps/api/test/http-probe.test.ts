import { createConnection, createServer, type Socket } from "node:net";
import { once } from "node:events";
import { expect, it } from "vitest";
import { probeHttp } from "../src/adapters/http-probe.js";

async function listen(onRequest: (socket: Socket) => void) {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.once("data", () => onRequest(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("TCP de teste indisponível.");
  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  };
}

function probe(port: number, timeoutMs = 1500) {
  return probeHttp((callback) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("error", (error) => callback(error));
    socket.once("connect", () => callback(null, socket));
  }, port, timeoutMs);
}

it.each([200, 404, 499, 500, 503])("classifica a resposta HTTP %s", async (status) => {
  const server = await listen((socket) => socket.end(`HTTP/1.1 ${status} Teste\r\nContent-Length: 0\r\n\r\n`));
  try {
    await expect(probe(server.port)).resolves.toBe(status < 500);
  } finally {
    await server.close();
  }
});

it("aceita 302 sem requisitar o destino do redirecionamento", async () => {
  let visits = 0;
  const destination = await listen((socket) => {
    visits++;
    socket.end("HTTP/1.1 503 Falha\r\n\r\n");
  });
  const redirect = await listen((socket) => socket.end(
    `HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:${destination.port}/\r\nContent-Length: 0\r\n\r\n`,
  ));
  try {
    await expect(probe(redirect.port)).resolves.toBe(true);
    expect(visits).toBe(0);
  } finally {
    await redirect.close();
    await destination.close();
  }
});

it("aguarda a resposta final após o status informativo", async () => {
  const server = await listen((socket) =>
    socket.end("HTTP/1.1 103 Early Hints\r\n\r\nHTTP/1.1 500 Error\r\n\r\n"));
  try {
    await expect(probe(server.port)).resolves.toBe(false);
  } finally {
    await server.close();
  }
});

it("rejeita timeout e conexão recusada", async () => {
  const server = await listen(() => undefined);
  try {
    await expect(probe(server.port, 100)).resolves.toBe(false);
  } finally {
    await server.close();
  }
  await expect(probe(server.port)).resolves.toBe(false);
});
