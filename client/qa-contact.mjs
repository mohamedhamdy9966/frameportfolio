// Temporary QA script — deleted after use.
export default async function run(page, ui) {
  await page.locator("#contact").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);

  const btnBefore = await page.locator("button[type=submit]").boundingBox();
  await page.screenshot({ path: process.env.TEMP + "/taxi-form-idle.png" });
  const first = await ui.snapshot({ full: true });

  // Grab the budget chips exactly as rendered.
  const chips = await page.$$eval("#budget-label + div button", (nodes) =>
    nodes.map((n) => n.textContent.trim()),
  );

  // Fill and submit invalid, then valid.
  const name = page.locator("#contact-name");
  const email = page.locator("#contact-email");
  const message = page.locator("#contact-message");

  await name.fill("A");
  await email.fill("not-an-email");
  await message.fill("short");
  await page.locator("button[type=submit]").click();
  await page.waitForTimeout(400);
  const afterInvalid = await page.$$eval("form p", (nodes) =>
    nodes.map((n) => n.textContent.trim()).filter(Boolean),
  );
  const focusedId = await page.evaluate(() => document.activeElement?.id);
  const btnAfter = await page.locator("button[type=submit]").boundingBox();
  await page.screenshot({ path: process.env.TEMP + "/taxi-form-errors.png" });

  await name.fill("Nour Ibrahim");
  await email.fill("nour@company.com");
  await message.fill(
    "We need a booking platform with payments and an admin dashboard.",
  );
  // Pick a budget chip.
  await page.locator("#budget-label + div button").nth(1).click();
  const pressed = await page.$$eval("#budget-label + div button", (nodes) =>
    nodes
      .filter((n) => n.getAttribute("aria-pressed") === "true")
      .map((n) => n.textContent.trim()),
  );
  await page.locator("button[type=submit]").click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: process.env.TEMP + "/taxi-form-status.png" });
  const statusText = await page.$$eval("[role=status],[role=alert]", (nodes) =>
    nodes.map((n) => n.textContent.trim()),
  );

  // Focus on name must not have been lost to a layout shift: second submit.
  return {
    chips,
    afterInvalid,
    focusedId,
    buttonShift:
      btnBefore && btnAfter ? Math.round(btnAfter.y - btnBefore.y) : null,
    pressed,
    statusText,
    bodyChars: (await page.evaluate(() => document.body.innerText)).length,
    sectionTitles: first
      .split("\n")
      .filter((l) => /heading/.test(l))
      .slice(0, 20),
  };
}
