import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdir, open, readdir, rm } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export const maxUpload = 32 * 1024 * 1024;

function fileName(value) {
  if (
    !value ||
    Buffer.byteLength(value) > 230 ||
    /^[.]|[/\\\p{Cc}\p{Cs}]/u.test(value) ||
    value.endsWith(".part")
  )
    throw Error("文件名无效");
  return value;
}

export async function files(req, res, run, params) {
  const dir = run.env.ICEPORT_FILE_DIR;
  if (req.method === "GET" && !params.has("name")) {
    const entries = await readdir(dir, { withFileTypes: true });
    const names = entries.filter(
      (e) => e.isFile() && !e.name.startsWith(".") && !e.name.endsWith(".part"),
    );
    res.end(
      JSON.stringify({
        files: names.slice(0, 500).map((e) => e.name),
        more: names.length > 500,
        limit: maxUpload,
      }),
    );
    return;
  }
  const name = fileName(params.get("name"));
  const target = `${dir}/${name}`;
  if (req.method === "GET") {
    const handle = await open(
      target,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw Error("文件不可用");
      res.writeHead(200, {
        "content-type": "application/octet-stream",
        "content-length": info.size,
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(
          name,
        ).replaceAll("'", "%27")}`,
      });
      await pipeline(handle.createReadStream({ autoClose: false }), res);
    } finally {
      await handle.close();
    }
    return;
  }
  if (req.method === "DELETE") {
    await rm(target);
    res.end('{"ok":true}');
    return;
  }
  if (req.method !== "PUT") throw Error("文件操作不支持");
  const length = Number(req.headers["content-length"]);
  if (!Number.isSafeInteger(length) || length < 0 || length > maxUpload)
    throw Error("单个上传文件最大 32 MiB");
  const tempDir = `${run.env.HOME}/.uploads`;
  await mkdir(tempDir, { mode: 0o700, recursive: true });
  const temp = `${tempDir}/${randomUUID()}`;
  const handle = await open(temp, "wx", 0o600);
  let size = 0;
  try {
    const limiter = new Transform({
      transform(chunk, enc, callback) {
        size += chunk.length;
        callback(size > length ? Error("文件长度不符") : null, chunk);
      },
    });
    await pipeline(
      req,
      limiter,
      handle.createWriteStream({ autoClose: false }),
    );
    if (size !== length) throw Error("文件长度不符");
    await link(temp, target);
    res.writeHead(201, { "content-type": "application/json" });
    res.end('{"ok":true}');
  } finally {
    await handle.close();
    await rm(temp, { force: true });
  }
}
