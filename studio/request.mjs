import { request } from "node:http";

import { deskPort } from "./paths.mjs";

// node:http never follows redirects or consults the browser proxy.
export function command(data, key) {
  return new Promise((resolve, reject) => {
    const call = request(
      {
        host: "127.0.0.1",
        port: deskPort,
        path: "/v1/command",
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(65000),
      },
      (res) => {
        const parts = [];
        let total = 0;
        res.on("error", reject);
        res.on("data", (chunk) => {
          total += chunk.length;
          if (total > 960000) res.destroy(Error("响应过大"));
          else parts.push(chunk);
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(parts).toString()));
          } catch {
            reject(Error("本机服务响应无效"));
          }
        });
      },
    );
    call.on("error", reject);
    call.end(JSON.stringify(data));
  });
}
