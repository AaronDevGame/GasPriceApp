import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.js";

const env = {
  ORIGIN_URL: "https://gaspricebackend.onrender.com",
  PROXY_SHARED_SECRET: "a-test-secret-that-is-at-least-32-characters",
};

test("blocks admin routes before reaching the origin", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("origin must not be called");
  };
  try {
    const response = await worker.fetch(
      new Request("https://proxy.example/admin/routes", {
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      }),
      env,
    );
    assert.equal(response.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects unsupported methods on public routes", async () => {
  const response = await worker.fetch(
    new Request("https://proxy.example/health", {
      method: "POST",
      headers: { "CF-Connecting-IP": "203.0.113.10" },
    }),
    env,
  );
  assert.equal(response.status, 405);
});

test("forwards the public fuel-adjustment feed and blocks its admin import", async () => {
  const originalFetch = globalThis.fetch;
  let forwardedUrl;
  globalThis.fetch = async (input) => {
    forwardedUrl = input.toString();
    return Response.json({ items: [] });
  };
  try {
    const response = await worker.fetch(
      new Request("https://proxy.example/fuel-prices/adjustments?weeks=3", {
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      }),
      env,
    );
    assert.equal(response.status, 200);
    assert.equal(forwardedUrl,
      "https://gaspricebackend.onrender.com/fuel-prices/adjustments?weeks=3");

    const adminResponse = await worker.fetch(
      new Request("https://proxy.example/admin/fuel-prices/adjustments/import", {
        method: "POST",
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      }),
      env,
    );
    assert.equal(adminResponse.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("forwards DOE prices and keeps DOE import admin-only", async () => {
  const originalFetch = globalThis.fetch;
  let forwardedUrl;
  globalThis.fetch = async (input) => {
    forwardedUrl = input.toString();
    return Response.json({ prices: [] });
  };
  try {
    const response = await worker.fetch(new Request(
      "https://proxy.example/fuel-prices/doe?latitude=14.6&longitude=121.0",
      { headers: { "CF-Connecting-IP": "203.0.113.10" } }), env);
    assert.equal(response.status, 200);
    assert.equal(forwardedUrl,
      "https://gaspricebackend.onrender.com/fuel-prices/doe?latitude=14.6&longitude=121.0");
    const admin = await worker.fetch(new Request(
      "https://proxy.example/admin/fuel-prices/doe/import",
      { method: "POST", headers: { "CF-Connecting-IP": "203.0.113.10" } }), env);
    assert.equal(admin.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("forwards the featured fuel-price feed", async () => {
  const originalFetch = globalThis.fetch;
  let forwardedUrl;
  globalThis.fetch = async (input) => {
    forwardedUrl = input.toString();
    return Response.json({ groups: [] });
  };
  try {
    const response = await worker.fetch(new Request(
      "https://proxy.example/fuel-prices/featured",
      { headers: { "CF-Connecting-IP": "203.0.113.10" } }), env);
    assert.equal(response.status, 200);
    assert.equal(forwardedUrl,
      "https://gaspricebackend.onrender.com/fuel-prices/featured");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("replaces spoofed forwarding headers with authenticated values", async () => {
  const originalFetch = globalThis.fetch;
  let forwardedRequest;
  globalThis.fetch = async (input, init) => {
    forwardedRequest = { input: input.toString(), init };
    return Response.json({ ok: true }, { headers: { "Cache-Control": "public, max-age=3600" } });
  };
  try {
    const response = await worker.fetch(
      new Request("https://proxy.example/fuel-prices?province=Cebu", {
        headers: {
          "CF-Connecting-IP": "203.0.113.10",
          "X-Forwarded-For": "198.51.100.20",
          "X-Real-IP": "198.51.100.21",
          "X-GasPrice-Client-IP": "198.51.100.22",
          "X-GasPrice-Proxy-Secret": "attacker-value",
        },
      }),
      env,
    );

    assert.equal(forwardedRequest.input,
      "https://gaspricebackend.onrender.com/fuel-prices?province=Cebu");
    assert.equal(forwardedRequest.init.headers.get("X-Forwarded-For"), null);
    assert.equal(forwardedRequest.init.headers.get("X-Real-IP"), null);
    assert.equal(forwardedRequest.init.headers.get("X-GasPrice-Client-IP"), "203.0.113.10");
    assert.equal(forwardedRequest.init.headers.get("X-GasPrice-Proxy-Secret"),
      env.PROXY_SHARED_SECRET);
    assert.equal(response.headers.get("Cache-Control"), "no-store, private, max-age=0");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fails closed when the shared secret is missing", async () => {
  const response = await worker.fetch(
    new Request("https://proxy.example/health", {
      headers: { "CF-Connecting-IP": "203.0.113.10" },
    }),
    { ORIGIN_URL: env.ORIGIN_URL },
  );
  assert.equal(response.status, 503);
});

test("rejects removed player-data routes", async () => {
  for (const method of ["GET", "PATCH"]) {
    const response = await worker.fetch(new Request("https://proxy.example/player/data", { method }), env);
    assert.equal(response.status, 404);
  }
});

test("forwards news and subscription methods while rejecting arbitrary nested paths and admin imports", async () => {
  const originalFetch = globalThis.fetch;
  const forwarded = [];
  globalThis.fetch = async (input, init) => {
    forwarded.push({ url: input.toString(), method: init.method });
    return Response.json({ data: null });
  };
  try {
    for (const [path, method] of [
      ["/fuel-news?limit=20", "GET"], ["/fuel-news/latest", "GET"],
      ["/fuel-advice?fuelType=diesel&oilCompany=Fixture", "GET"],
      ["/fuel-news/12345678-1234-1234-1234-123456789abc", "GET"],
      ["/fuel-news/subscription", "GET"], ["/fuel-news/subscription", "PUT"], ["/fuel-news/subscription", "DELETE"],
    ]) {
      const response = await worker.fetch(new Request(`https://proxy.example${path}`, {
        method, headers: { "CF-Connecting-IP": "203.0.113.10" },
      }), env);
      assert.equal(response.status, 200);
      assert.equal(forwarded.at(-1).url, env.ORIGIN_URL + path);
      assert.equal(forwarded.at(-1).method, method);
    }
    const count = forwarded.length;
    for (const path of ["/admin/fuel-news/import", "/fuel-news/arbitrary", "/fuel-news/latest/nested", "/fuel-advice/nested"]) {
      assert.equal((await worker.fetch(new Request(`https://proxy.example${path}`), env)).status, 404);
    }
    assert.equal((await worker.fetch(new Request("https://proxy.example/fuel-news/latest", { method: "POST" }), env)).status, 405);
    assert.equal((await worker.fetch(new Request("https://proxy.example/fuel-advice", { method: "POST" }), env)).status, 405);
    assert.equal(forwarded.length, count);
  } finally { globalThis.fetch = originalFetch; }
});

test("forwards exact DOE browse GETs and rejects other methods and nested paths", async () => {
  const originalFetch = globalThis.fetch;
  const forwarded = [];
  globalThis.fetch = async (url, init) => {
    forwarded.push({ url: url.toString(), method: init.method });
    return Response.json({ data: { locations: [], selected: null } });
  };
  const browse = (path, method = "GET") => worker.fetch(new Request(
    "https://proxy.example" + path,
    { method, headers: { "CF-Connecting-IP": "203.0.113.10", Accept: "application/json" } },
  ), env);
  try {
    for (const query of ["", "?city=Baler&province=Aurora", "?city=&province=Marinduque"]) {
      const path = "/fuel-prices/doe/browse" + query;
      const response = await browse(path);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { data: { locations: [], selected: null } });
      assert.deepEqual(forwarded.at(-1), { url: env.ORIGIN_URL + path, method: "GET" });
    }
    const count = forwarded.length;
    assert.equal((await browse("/fuel-prices/doe/browse", "POST")).status, 405);
    assert.equal((await browse("/fuel-prices/doe/browse/nested")).status, 404);
    assert.equal(forwarded.length, count);
  } finally { globalThis.fetch = originalFetch; }
});


test("forwards map batch reads and preserves only public geography caching and 304", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamStatus = 200;
  globalThis.fetch = async (url, init) => {
    assert.equal(new URL(url).origin, "https://gaspricebackend.onrender.com");
    return new Response(upstreamStatus === 304 ? null : JSON.stringify({ data: {} }), {
      status: upstreamStatus,
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=31536000, immutable", ETag: '"fixture"', Vary: "Accept-Encoding" },
    });
  };
  try {
    const base = "https://map.example";
    const make = (path, method = "GET") => new Request(base + path, { method,
      headers: { "CF-Connecting-IP": "203.0.113.10", Origin: base, "Sec-Fetch-Site": "same-origin" },
      ... (method === "POST" ? { body: "{}" } : {}),
    });
    for (const path of ["/fuel-prices/map/geography/index", "/fuel-prices/map/geography/ph-2026q3-v1/1303900000-01"]) {
      for (const status of [200, 304]) {
        upstreamStatus = status;
        const response = await worker.fetch(make(path), env);
        assert.equal(response.status, status);
        assert.equal(response.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
        assert.equal(response.headers.get("ETag"), '"fixture"');
      }
    }
    upstreamStatus = 200;
    for (const [path, method] of [
      ["/fuel-prices/reports", "POST"], ["/fuel-prices/reports/ocr", "POST"],
      ["/fuel-prices/reports/current?stationId=traffic%2F25653776", "GET"],
    ]) {
      assert.equal((await worker.fetch(make(path, method), env)).status, 200, path);
      assert.equal((await worker.fetch(make(path, method === "POST" ? "GET" : "POST"), env)).status, 405, path);
    }
    const prices = await worker.fetch(make("/fuel-prices/map/prices", "POST"), env);
    assert.equal(prices.status, 200);
    assert.equal(prices.headers.get("Cache-Control"), "no-store, private, max-age=0");
    for (const path of ["/fuel-prices/map/geography/old/1303900000-01", "/fuel-prices/map/geography/ph-2026q3-v1/arbitrary", "/fuel-prices/map/unknown"]) {
      assert.equal((await worker.fetch(make(path), env)).status, 404);
    }
    assert.equal((await worker.fetch(make("/fuel-prices/map/prices"), env)).status, 405);
    upstreamStatus = 404;
    const missing = await worker.fetch(make("/fuel-prices/map/geography/ph-2026q3-v1/9999999999-01"), env);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("Cache-Control"), "no-store, private, max-age=0");
  } finally { globalThis.fetch = originalFetch; }
});
