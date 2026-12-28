import { expect, test } from "@playwright/test";
import { at } from "../e2e/parchment";

test("production revision", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  const { buildId } = await response.json();
  console.log("production build", buildId);
  expect(buildId).toBe("e7bced28f64cbdcb7f7edffa4aa561b056f5cd4d");
});

for (const locale of ["en","ja"]) {
  test(locale+" launch and keyboard replacement", async ({page})=>{
    await page.addInitScript(lang => {
      localStorage.setItem("hakuba:locale",lang);
      localStorage.setItem("hakuba:table-look","flat");
      localStorage.setItem("hakuba:table-seen","1");
      Object.defineProperty(navigator,"permissions",{value:{query:async()=>({state:"prompt"})}});
      Object.defineProperty(navigator,"geolocation",{value:{getCurrentPosition:()=> {
        document.body.dataset.calls=String(Number(document.body.dataset.calls||0)+1);
      }}});
    },locale);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang",locale);
    const input=page.locator('input[type=search]:visible').first();
    await expect(input).toBeVisible({timeout:20000});
    await expect(input).toHaveAttribute("autocorrect","off");
    await expect(input).toHaveAttribute("autocapitalize","none");
    await expect(input).toHaveAttribute("spellcheck","false");
    await input.fill("cortin");
    await input.evaluate(el=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(el,"Certain");
      el.dispatchEvent(new InputEvent("input",{inputType:"insertReplacementText",bubbles:true}));
    });
    await page.getByRole("button",{name:/cortin/}).first().click({timeout:30000});
    await expect(input).toHaveValue("cortin");
    await input.press("Escape");
    await expect(page.locator("body")).not.toHaveAttribute("data-calls",/./);
    await page.getByRole("button",{name:locale==="ja"?"現在地を使用":"Use my location",exact:true}).first().click({timeout:30000});
    await expect(page.locator("body")).toHaveAttribute("data-calls","1");
  });
}
