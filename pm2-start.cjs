"use strict";
// pm2 launcher — injects "start" command, then import triggers auto-start in index.js
process.argv = [process.argv[0], "/mnt/e/Desktop/study/openhermes/openhermes/dist/index.js", "start"];
async function boot() {
  // Importing index.js triggers its top-level auto-start (calls main() once)
  await import("/mnt/e/Desktop/study/openhermes/openhermes/dist/index.js");
}
boot().catch((err) => { console.error(err); process.exit(1); });
