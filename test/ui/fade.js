const puppeteer = require("puppeteer");
const path = require("path"),
  { config } = require("./utils"),
  setup = require("../../config/setup");

// FADE needs a rooted tree, so the flow has two steps: upload the protein
// alignment, then pick the outgroup leaf on the tree page.
const fade_dataset = {
  path: path.resolve(__dirname, "..", "res", "Flu.fasta.aa"),
};

describe("submit fade jobs", () => {
  let browser, page;

  before(async function () {
    browser = await puppeteer.launch(config.browser);
    page = (await browser.pages())[0];
    await page.setViewport(config.viewport);
  });

  after(async function () {
    await browser.close();
  });

  it("fade with an outgroup chosen on the select-root page", async () => {
    await page.goto(`http://${setup.host}:${setup.port}/fade`);
    const file_input = await page.$("#seq-file");
    await file_input.uploadFile(fade_dataset.path);
    await page.click("#submit-button");

    await page.waitForSelector("#fade-root-submit-button");
    // The alignment has no rooted tree, so the user has to choose a root.
    const disabled = await page.$eval(
      "#fade-root-submit-button",
      (button) => button.disabled
    );
    if (!disabled) throw new Error("submit should wait for a root choice");

    await page.select(
      "#fade-root-select",
      await page.$eval(
        "#fade-root-select option:nth-child(2)",
        (option) => option.value
      )
    );
    await page.click("#fade-root-submit-button");

    await page.waitForSelector("#summary-div", { timeout: 1000 * 60 * 60 });
  });
});
