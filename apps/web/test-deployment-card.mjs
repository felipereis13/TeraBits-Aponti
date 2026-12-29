import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("cartão mostra o commit do deploy e a tag original no rollback", async () => {
  const vite = await createServer({ server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } });
  try {
    const { DeploymentCard } = await vite.ssrLoadModule("/src/pages/deployment-views.tsx");
    const row = {
      startedAt: "2026-12-28T12:00:00Z", finishedAt: "2026-12-28T12:01:15Z",
      imageTag: "deploy-106598ea-2d92-43d2-a6f5-0a580283ef9a", status: "ONLINE",
      commitSha: "1234567890abcdef1234567890abcdef12345678",
    };
    const render = (tipo, gatilho) => renderToStaticMarkup(createElement(DeploymentCard, { row: { ...row, tipo, gatilho } }));
    const build = render("DEPLOY", "PRIMEIRO_DEPLOY");
    assert.match(build, /Primeiro deploy/);
    assert.match(build, /12345678</);
    assert.match(build, /1min 15s/);
    assert.match(render("DEPLOY", "DEPLOY_MANUAL"), /Deploy manual/);
    const rollback = render("ROLLBACK", "ROLLBACK");
    assert.match(rollback, /Rollback/);
    assert.ok(rollback.includes(row.imageTag));
    assert.doesNotMatch(rollback, /12345678/);
  } finally {
    await vite.close();
  }
});
