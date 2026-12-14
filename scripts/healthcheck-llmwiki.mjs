#!/usr/bin/env node
/**
 * Health probe for the `llmwiki` container.
 *
 * ## Why a script and not `curl`
 *
 * The runtime image is `node:24-slim` with `postgresql-client` added; it carries no
 * `curl` and no `wget`. Node is guaranteed to be there because it IS the process under
 * test, so the probe uses the same runtime the product uses.
 *
 * ## Why it does not probe 127.0.0.1
 *
 * The listener binds the interface that carries the default route, not loopback (see
 * the `LLMWIKI_HOST` note in `compose/backend.include.yml`). Probing `127.0.0.1:4173`
 * from inside the container would be refused, and a healthcheck that fails for the
 * wrong reason is worse than none. The probe therefore resolves the same non-internal
 * IPv4 address `docker/entry.sh` resolves, and additionally tries the candidates below
 * so a future bind change surfaces as a pass or a diagnosable miss, not a mystery.
 *
 * ## What "healthy" means
 *
 * HTTP 200 AND a JSON body whose `status` is `"ok"`. A 200 from something that is not
 * this service is not health, and `/health` is the graph sub-app's pinned shape:
 * `{status: "ok", service: "aks-reference-server", version: "0.2.0"}`.
 *
 * Every failure path prints WHY to stdout, which Docker copies into
 * `docker inspect .State.Health.Log`. No sleeps: a single request with a hard timeout.
 */

import http from "node:http";
import os from "node:os";

const PORT = Number(process.env.LLMWIKI_PORT ?? 4173);
const TIMEOUT_MS = 4000;

/** Non-internal IPv4 addresses, preferring the `eth*` interface Docker uses. */
function candidateHosts() {
  const all = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      const isIpv4 = address.family === "IPv4" || address.family === 4;
      if (isIpv4 && !address.internal) all.push({ name, address: address.address });
    }
  }
  const preferred = all.filter((entry) => entry.name.startsWith("eth"));
  const ordered = [...preferred, ...all.filter((entry) => !entry.name.startsWith("eth"))];
  // Loopback LAST, not first: it only answers if the process was deliberately bound
  // to it, which is the `make up-closed` / pinned-LLMWIKI_HOST shape.
  return [...ordered.map((entry) => entry.address), "127.0.0.1"];
}

/** GET /health on one host. Resolves to a verdict, never rejects. */
function probe(host) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const request = http.get({ host, port: PORT, path: "/health", timeout: TIMEOUT_MS }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        if (body.length < 4096) body += chunk;
      });
      res.on("end", () => {
        if (res.statusCode !== 200) {
          finish({ ok: false, host, reason: `HTTP ${res.statusCode} body=${body.slice(0, 200)}` });
          return;
        }
        try {
          const parsed = JSON.parse(body);
          if (parsed?.status === "ok") {
            finish({ ok: true, host, detail: body.slice(0, 200) });
            return;
          }
          finish({ ok: false, host, reason: `status field is not "ok": ${body.slice(0, 200)}` });
        } catch {
          finish({ ok: false, host, reason: `body is not JSON: ${body.slice(0, 200)}` });
        }
      });
      res.on("error", (error) => finish({ ok: false, host, reason: `response error: ${error.message}` }));
    });

    request.on("timeout", () => {
      request.destroy();
      finish({ ok: false, host, reason: `timed out after ${TIMEOUT_MS}ms` });
    });
    request.on("error", (error) => finish({ ok: false, host, reason: `request error: ${error.message}` }));
  });
}

const attempts = [];
for (const host of candidateHosts()) {
  const result = await probe(host);
  attempts.push(result);
  if (result.ok) {
    console.log(`healthy: GET http://${host}:${PORT}/health -> ${result.detail}`);
    process.exit(0);
  }
}

console.log(`unhealthy: GET /health on port ${PORT} failed on every candidate address`);
for (const attempt of attempts) {
  console.log(`  ${attempt.host}: ${attempt.reason}`);
}
process.exit(1);
