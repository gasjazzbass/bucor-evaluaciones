const { test, expect } = require("@playwright/test");

test("la pantalla de ingreso carga", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  // Cortar Supabase en el navegador: ni lectura ni escritura contra producción.
  await page.context().route(/supabase\.co/i, (route) => route.abort("blockedbyclient"));
  await page.context().routeWebSocket(/supabase\.co/i, (ws) => ws.close());

  const respuestasSupabase = [];
  page.on("response", (res) => {
    if (/supabase\.co/i.test(res.url())) respuestasSupabase.push(res.url());
  });

  await page.addInitScript(() => {
    window.__smokeErrors = [];
    window.addEventListener("error", (event) => {
      window.__smokeErrors.push(event.message || String(event.error));
    });
    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason;
      window.__smokeErrors.push(reason instanceof Error ? reason.message : String(reason));
    });
  });

  await page.goto("/");

  // Los scripts de la app terminan de correr (o dejan un error) antes de afirmar.
  await page.waitForFunction(() => window.Gota || window.__smokeErrors.length > 0);

  await expect(page.locator("#screen-login")).toBeVisible();
  await expect(page.locator("#screen-app")).toBeHidden();
  await expect(page.locator("#screen-login h1")).toHaveText("Evaluación de Natación");
  await expect(page.locator("#login-email")).toBeVisible();
  await expect(page.locator("#login-pass")).toBeVisible();
  await expect(page.locator("#login-btn")).toHaveText("Ingresar");
  await expect(page.locator("#btn-google")).toContainText("Continuar con Google");

  const initErrors = await page.evaluate(() => window.__smokeErrors);
  const limpiar = (msg) => String(msg).replace(/^Uncaught (?:\w+):\s*/, "");
  const allErrors = [...new Set([...errors, ...initErrors].map(limpiar))];
  expect(allErrors, "errores de JavaScript no capturados").toEqual([]);
  expect(respuestasSupabase, "no debe llegar ninguna respuesta de Supabase").toEqual([]);
});
