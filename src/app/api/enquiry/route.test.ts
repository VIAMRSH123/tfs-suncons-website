import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { products } from "@/content/products";
import { POST } from "./route";

type Received = { headers: Record<string, string | string[] | undefined>; body: unknown };

const DELIVERY_VARS = [
  "ENQUIRY_WEBHOOK_URL",
  "ENQUIRY_WEBHOOK_TOKEN",
  "RESEND_API_KEY",
  "ENQUIRY_TO_EMAIL",
  "ENQUIRY_FROM_EMAIL",
] as const;

let receiver: Server;
let receiverUrl: string;
let received: Received[] = [];

beforeAll(async () => {
  receiver = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      received.push({
        headers: req.headers,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
      });
      res.statusCode = 200;
      res.end("ok");
    });
  });
  await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/enquiry`;
});

afterAll(async () => {
  await new Promise((resolve) => receiver.close(resolve));
});

// The limiter is per-process and keyed by IP, so every test uses its own address.
let counter = 0;
let ip = "";

beforeEach(() => {
  received = [];
  ip = `203.0.113.${++counter}`;
  for (const name of DELIVERY_VARS) delete process.env[name];
});

afterEach(() => {
  for (const name of DELIVERY_VARS) delete process.env[name];
});

const valid = {
  name: "Asha Rao",
  company: "Rao Wholesale",
  email: "asha@example.com",
  businessType: "wholesale",
  interest: "rice",
  message: "Please quote for a monthly supply.",
};

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/enquiry", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/enquiry", () => {
  it("delivers a valid enquiry to the configured webhook and returns 200", async () => {
    process.env.ENQUIRY_WEBHOOK_URL = receiverUrl;
    process.env.ENQUIRY_WEBHOOK_TOKEN = "s3cret";
    const product = products.find((p) => p.packSizes.length > 0)!;
    const packSize = product.packSizes[0];

    const response = await post({
      ...valid,
      items: [{ slug: product.slug, packSize, quantity: 3 }],
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(received).toHaveLength(1);
    expect(received[0].headers.authorization).toBe("Bearer s3cret");
    expect(received[0].body).toMatchObject({
      source: "website",
      name: valid.name,
      company: valid.company,
      email: valid.email,
      items: [{ slug: product.slug, name: product.name, packSize, quantity: 3 }],
    });
  });

  it("returns 503 not_configured when no delivery channel is set", async () => {
    const response = await post(valid);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, code: "not_configured" });
    expect(received).toHaveLength(0);
  });

  it("returns 422 with per-field errors for invalid input", async () => {
    process.env.ENQUIRY_WEBHOOK_URL = receiverUrl;

    const response = await post({ ...valid, name: "A", email: "not-an-email", message: "short" });
    const body = await response.json();

    expect(response.status).toBe(422);
    expect(body.ok).toBe(false);
    expect(body.code).toBe("invalid");
    expect(Object.keys(body.issues).sort()).toEqual(["email", "message", "name"]);
    expect(received).toHaveLength(0);
  });

  it("silently accepts a filled honeypot and delivers nothing", async () => {
    process.env.ENQUIRY_WEBHOOK_URL = receiverUrl;

    const response = await post({ ...valid, website: "http://spam.example" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(received).toHaveLength(0);
  });
});
