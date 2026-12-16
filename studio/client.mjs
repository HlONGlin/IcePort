import { nasCommand } from "./server/nas-client.mjs";
import { command } from "./request.mjs";

const nas = !!process.env.ICEPORT_NAS_URL;
const dispatch = nas ? nasCommand : command;
const key = process.env.ICEPORT_AI_TOKEN;
if (!key) throw Error("请配置 ICEPORT_AI_TOKEN");
const [op, id, arg] = process.argv.slice(2);
if (op === "mcp") {
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { StdioServerTransport } =
    await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { z } = await import("zod");
  const server = new McpServer({ name: "iceport", version: "1.0.0" });
  const uuid = z.string().uuid();
  const rev = z.number().int().positive();
  for (const [name, description, inputSchema] of [
    ["list", "列出独立分区配置、版本和占用状态", {}],
    ...(nas ? [["status", "查看 NAS 浏览器运行状态", {}]] : []),
    [
      "start",
      nas
        ? "启动已授权的 NAS 分区，启动完成后归还锁"
        : "按指定版本启动独立分区并获取锁",
      { id: uuid, rev },
    ],
    ["stop", "停止 AI 启动的独立分区并归还锁", { id: uuid }],
    [
      "save",
      "创建分区，或带 id 和 rev 完整替换空闲分区的配置",
      {
        id: uuid.optional(),
        profile: z.object({
          name: z.string(),
          group: z.string(),
          locale: z.string(),
          zone: z.string(),
          width: z.number().int(),
          height: z.number().int(),
          node: z.string(),
          rev: z.number().int().nonnegative(),
        }),
      },
    ],
  ]) {
    server.registerTool(
      `iceport_${name}`,
      { description, inputSchema },
      async (args) => {
        const result = await dispatch({ op: name, ...args }, key);
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          isError: !!result.error,
        };
      },
    );
  }
  await server.connect(new StdioServerTransport());
} else {
  if (
    !(nas && op === "status") &&
    !["list", "start", "stop", "save"].includes(op)
  )
    throw Error("用法 list | start ID REV | stop ID | save ID或- JSON | mcp");
  const result = await dispatch(
    {
      op,
      id: id === "-" ? undefined : id,
      ...(op === "start" ? { rev: Number(arg) } : {}),
      ...(op === "save" ? { profile: JSON.parse(arg) } : {}),
    },
    key,
  );
  if (result.error) process.exitCode = 1;
  console.log(JSON.stringify(result, null, 2));
}
