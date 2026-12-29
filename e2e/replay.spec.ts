import { test, expect } from "@playwright/test";

test("step, create a fork, and switch between timelines", async ({page}) => {
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"PARADOX",exact:true})).toBeVisible();
  await expect(page.getByText("No events yet.",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"Next checkpoint"}).click();
  await expect(page.getByText("Committed", {exact:false})).toBeVisible();
  await page.getByRole("button",{name:"Create alternate timeline"}).click();
  await expect(page.getByText("COUNTERFACTUAL",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Alternative",exact:true})).toHaveAttribute("aria-pressed","true");
  await expect(page.getByText("Node went offline",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"Original",exact:true}).click();
  await expect(page.getByText("No events yet.",{exact:false})).toBeVisible();
  await expect(page.getByText("ORIGINAL",{exact:true}).first()).toBeVisible();
  await page.getByRole("button",{name:"Alternative",exact:true}).click();
  await expect(page.getByText("COUNTERFACTUAL",{exact:true})).toBeVisible();
});

test("event causality and responsive layout", async ({page}) => {
  await page.setViewportSize({width:390,height:850});
  await page.goto("/");
  const scrubber=page.getByRole("slider",{name:"Replay checkpoint"});
  await scrubber.press("End");
  await expect(page.getByRole("button",{name:/apply.*Applied/}).first()).toBeVisible();
  await page.getByRole("button",{name:/apply.*Applied/}).first().click();
  await expect(page.getByText("Causal chain",{exact:true})).toBeVisible();
  const ancestry=page.locator(".chain-item");
  await expect(ancestry).toHaveCount(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test("saved session survives a page reload and import rejects invalid files", async ({page}) => {
  await page.goto("/");
  await page.getByRole("button",{name:"Next checkpoint"}).click();
  await page.getByRole("button",{name:"Create alternate timeline"}).click();
  await page.getByRole("button",{name:"Save locally"}).click();
  await expect(page.getByRole("status")).toHaveText("Session saved in this browser.");
  await page.reload();
  await page.getByRole("button",{name:"Restore local"}).click();
  await expect(page.getByText("COUNTERFACTUAL",{exact:true})).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Session restored.");
  await page.getByLabel("Import session file").setInputFiles({name:"bad.json",mimeType:"application/json",buffer:Buffer.from('{"schema":900}')});
  await expect(page.getByRole("status")).toHaveText("Unsupported session version");
  await expect(page.getByText("COUNTERFACTUAL",{exact:true})).toBeVisible();
});

test("named fault scenarios show distinct final states", async ({page}) => {
  await page.goto("/");
  await page.getByLabel("Scenario",{exact:true}).selectOption("divergence");
  await page.getByRole("slider",{name:"Replay checkpoint"}).press("End");
  await expect(page.getByText("1 stale",{exact:true}).first()).toBeVisible();
});
