import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InvestigationSummary } from "./InvestigationSummary.tsx";

describe("Simulation explanation presentation", () => {
  it("WEB-SUM-01 renders headings, nested lists, emphasis, and code as readable elements", () => {
    const html = renderToStaticMarkup(createElement(InvestigationSummary, {
      text: "### What happened\n\nThe engine is **too hot**.\n\n- Coolant: 125\n  - Rule: `warn-engine-overheat-v1`\n\n### What we cannot tell\n\n*The cause is unknown.*",
    }));
    expect(html).toContain("<h4>What happened</h4>");
    expect(html).toContain("<strong>too hot</strong>");
    expect(html).toContain("<code>warn-engine-overheat-v1</code>");
    expect(html.match(/<ul>/g)).toHaveLength(2);
    expect(html).toContain("<em>The cause is unknown.</em>");
    expect(html).not.toContain("###");
  });

  it("WEB-SUM-02 prevents model text from injecting HTML, links, or remote images", () => {
    const html = renderToStaticMarkup(createElement(InvestigationSummary, {
      text: '<script>alert(1)</script>\n\n<img src="https://example.com/tracker" onerror="alert(1)">\n\n[Click](javascript:alert%281%29)\n\n![track](https://example.com/tracker)\n\n**Safe summary**',
    }));
    expect(html).toContain("<strong>Safe summary</strong>");
    expect(html).toContain("Click");
    expect(html).not.toMatch(/<script|<img|<a\b|onerror=|javascript:|https:\/\/example/);
  });
});
