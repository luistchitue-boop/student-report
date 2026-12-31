/* eslint-disable @typescript-eslint/no-require-imports -- Node's test runner uses CommonJS here. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const component = fs.readFileSync(path.join(root, "src/app/student/student-ai-client.tsx"), "utf8");
const config = fs.readFileSync(path.join(root, "src/app/student/ai/tavus-config.ts"), "utf8");
const sidebar = fs.readFileSync(path.join(root, "src/app/student/student-app-shell.tsx"), "utf8");
const aiPage = fs.readFileSync(path.join(root, "src/app/student/ai/page.tsx"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

test("student AI uses the Tavus embed package from the latest dist-tag", () => {
  assert.equal(packageJson.dependencies["@tavus/embed"], "latest");
  assert.match(component, /^"use client";/);
  assert.match(component, /import "@tavus\/embed";/);
  assert.match(component, /<tavus-embed deployment-id=\{TAVUS_DEPLOYMENT_ID\}/);
});

test("student AI uses the supplied deployment and no server Tavus API key", () => {
  assert.match(config, /709737a1-cbdf-472f-93c3-744cb417cbbb/);
  assert.equal(fs.existsSync(path.join(root, "src/app/api/student/ai-conversation/route.ts")), false);
  assert.doesNotMatch(component, /TAVUS_API_KEY|tavusapi\.com|createCallObject/);
});

test("student sidebar marks IA as coming soon and disables navigation", () => {
  assert.match(sidebar, /label: "IA", href: "\/student\/ai", icon: Sparkles, comingSoon: true/);
  assert.match(sidebar, /comingSoon \? \{ disabled: true \}/);
  assert.match(sidebar, /<Badge variant="secondary"[^>]*>Em breve<\/Badge>/);
  assert.match(sidebar, /tooltip=\{comingSoon \? `\$\{label\} · Em breve` : label\}/);
});

test("direct visits to the unfinished student AI page are redirected", () => {
  assert.match(aiPage, /redirect\("\/student\/assignments"\)/);
  assert.doesNotMatch(aiPage, /StudentAiClient/);
});
