import { test, expect } from "@playwright/test";

test("streaming previews cannot execute scripts or invoke the data bridge", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5174/sign-in");
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.id = "preview";
    frame.src = "/ask-sandbox.html";
    frame.onload = () => {
      const channel = new MessageChannel();
      channel.port1.onmessage = ({ data }) => {
        if (data.type === "ready")
          channel.port1.postMessage({
            type: "paint",
            interactive: false,
            css: "",
            html: '<h1>Safe preview</h1><script>document.querySelector("h1").textContent="Executed";Websandbox.connection.remote.getJournal({});</script>',
          });
        if (data.type === "call") document.body.dataset.previewCalled = "true";
      };
      frame.contentWindow!.postMessage("jus-ask-connect", "*", [channel.port2]);
    };
    document.body.append(frame);
  });
  const inner = page.frameLocator("#preview");
  await expect(
    inner.getByRole("heading", { name: "Safe preview" }),
  ).toBeVisible();
  expect(
    await page.locator("body").getAttribute("data-preview-called"),
  ).toBeNull();
});
