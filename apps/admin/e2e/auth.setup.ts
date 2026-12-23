import { expect, test as setup } from "@playwright/test";
import { authFile, uiLogin } from "./helpers.ts";

/** Her rol için bir kez gerçek giriş (şifre + 2FA); oturum çerezi sonraki testlerde yeniden kullanılır. */
for (const who of ["superAdmin", "viewer"] as const)
  setup(`giriş: ${who}`, async ({ page }) => {
    await uiLogin(page, who);
    await expect(page.getByRole("link", { name: "KALKAN DIGITAL" })).toBeVisible();
    await page.context().storageState({ path: authFile(who) });
  });
