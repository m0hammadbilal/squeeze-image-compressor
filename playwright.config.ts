import { defineConfig } from '@playwright/test';
const port=process.env.SQUEEZE_TEST_PORT||'4193';
const origin='http://127.0.0.1:'+port;
export default defineConfig({
  timeout:90_000,
  workers:1,
  testDir:'./tests',
  testMatch:'*.spec.ts',
  use:{
    channel:process.env.BROWSER_CHANNEL||'chrome',
    baseURL:origin,
    viewport:{width:1440,height:820}
  },
  webServer:{
    command:'node server/index.ts',
    url:origin,
    env:{PORT:port,PUBLIC_ORIGIN:origin,DATABASE_PATH:'test-results/squeeze-test.sqlite',ADMIN_ACCESS_TOKEN:''},
    reuseExistingServer:false
  },
  reporter:'list'
});
