import type { Duplex } from "node:stream";

const MAX_HEADER_BYTES = 16_384;

type OpenConnection = (callback: (error: Error | null | undefined, stream?: Duplex) => void) => void;

export function probeHttp(open: OpenConnection, port: number, timeoutMs: number) {
  return new Promise<boolean>((resolve) => {
    let channel: Duplex | undefined;
    let done = false;
    const timer = setTimeout(() => finish(false), timeoutMs);

    function finish(available: boolean) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      channel?.destroy();
      resolve(available);
    }

    open((error, stream) => {
      if (done) {
        stream?.destroy();
        return;
      }
      if (error || !stream) return finish(false);
      channel = stream;
      let headers = "";
      let bytes = 0;
      stream.on("data", (chunk: Buffer) => {
        bytes += chunk.byteLength;
        headers += chunk.subarray(0, MAX_HEADER_BYTES).toString("latin1");
        let end = headers.indexOf("\r\n\r\n");
        while (end >= 0) {
          const status = Number(/^HTTP\/1\.[01] ([1-5]\d{2})(?=[ \r])/.exec(headers)?.[1]);
          if (!Number.isInteger(status)) return finish(false);
          if (status >= 200 || status === 101) return finish(status < 500);
          // Informational responses are followed by a conclusive status.
          headers = headers.slice(end + 4);
          end = headers.indexOf("\r\n\r\n");
        }
        if (bytes >= MAX_HEADER_BYTES) finish(false);
      });
      stream.once("error", () => finish(false));
      stream.once("close", () => finish(false));
      // One request to the supplied connection. Location is never followed.
      stream.write(`GET / HTTP/1.0\r\nHost: localhost:${port}\r\nConnection: close\r\n\r\n`);
    });
  });
}
