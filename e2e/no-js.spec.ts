import { expect, test } from "@playwright/test";

import { company } from "../src/content/company";
import { products } from "../src/content/products";

// Handover §4: all copy is in the server HTML, and a <noscript> rule turns the
// scroll-reveal system off so nothing is left hidden. Prove it with scripting
// disabled. Names and contact details come from the content modules, so the
// test cannot drift from a second copy.

test.use({ javaScriptEnabled: false });

test("home page hero headline is visible without JavaScript", async ({
  page,
}) => {
  await page.goto("/");
  const heading = page.locator("h1#hero-heading");
  await expect(heading).toBeVisible();
  await expect(heading).toContainText("Quality that");
  await expect(heading).toContainText("travels well.");
  // The reveal system hides text via opacity/clip-path until scripts run; the
  // <noscript> override must leave it fully painted.
  const opacity = await heading.evaluate(
    (el) => getComputedStyle(el.querySelector("[data-line-inner]") ?? el).opacity,
  );
  expect(opacity).toBe("1");
});

test("every product name is visible on /products without JavaScript", async ({
  page,
}) => {
  await page.goto("/products");
  for (const product of products) {
    await expect(
      page.getByText(product.name, { exact: false }).first(),
      `${product.name} visible`,
    ).toBeVisible();
  }
});

test("contact details are visible on /contact without JavaScript", async ({
  page,
}) => {
  await page.goto("/contact");
  await expect(
    page.getByRole("link", { name: company.email }).first(),
  ).toBeVisible();
  for (const phone of company.phones) {
    await expect(
      page.getByText(phone.display).first(),
      `${phone.display} visible`,
    ).toBeVisible();
  }
  await expect(page.getByText(company.address.building).first()).toBeVisible();
});
