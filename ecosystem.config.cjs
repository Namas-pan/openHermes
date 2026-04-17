module.exports = {
  apps: [{
    name: "openhermes",
    script: "/mnt/e/Desktop/study/openhermes/openhermes/pm2-start.cjs",
    env: {
        DEEPSEEK_API_KEY: "sk-398513f05c6a44cd843d3be72570c31b",
        DEEPSEEK_BASE_URL: "https://api.deepseek.com/v1",
        OPENHERMES_SERVICE_TOKEN: "390b44ae58c632266b8ba09338aac11461f073a9fb07b9d4fd4044ca03be8b1d"
      },
    autorestart: true,
    max_restarts: 10,
    restart_delay: 3000,
    watch: false,
    merge_logs: true,
  }],
};
