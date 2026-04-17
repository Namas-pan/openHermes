/** 示例扩展：注册 echo 工具. */

export default {
  manifest: {
    name: "example-echo",
    version: "0.1.0",
    entry: "./index.js",
  },
  async activate(ctx) {
    ctx.registerTool({
      definition: {
        name: "echo",
        description: "Echo input back",
        parameters: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
        },
      },
      execute: async (args) => String(args.text ?? ""),
    });
    ctx.log.info("echo tool registered");
  },
};
