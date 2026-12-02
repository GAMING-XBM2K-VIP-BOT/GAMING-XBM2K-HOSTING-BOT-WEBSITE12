module.exports = {
  apps: [{
    name: "gaming-xbm2k-panel",
    script: "./dist/server.cjs",
    cwd: __dirname,
    instances: 1,
    exec_mode: "fork",
    autorestart: true,
    watch: false,
    max_memory_restart: "1G",
    env: {
      NODE_ENV: "production",
      PORT: process.env.PORT || 6767,
      ENABLE_DOCKER: process.env.ENABLE_DOCKER || "false"
    }
  }]
};
