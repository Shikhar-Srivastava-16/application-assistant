import { describe, expect, it } from "vitest";
import { escapeLatex, parseCsv, renderTemplate, serializeCsv, slugify } from "./index.js";

describe("csv", () => {
  it("parses and serializes rows without losing data", () => {
    const raw = [
      "id,name,company,links,deadline,requirements,location,notes",
      'role-1,"Engineer, Senior","Acme","https://a.example;https://b.example",2026-12-31,"TypeScript & Go",Remote,"note, with comma"',
    ].join("\n");
    const { rows, warnings } = parseCsv(raw);
    expect(warnings).toEqual([]);
    expect(rows[0]).toMatchObject({
      id: "role-1",
      name: "Engineer, Senior",
      company: "Acme",
      deadline: "2026-12-31",
      requirements: "TypeScript & Go",
    });
    expect(serializeCsv(rows)).toContain("Engineer, Senior");
  });

  it("generates ids, deduplicates, and warns on invalid links", () => {
    const raw = [
      "id,name,company,links,deadline,requirements,location,notes",
      ",Engineer,Acme,not-a-url,,,,",
      ",Engineer,Acme,https://example.com,,,,",
    ].join("\n");
    const { rows, warnings } = parseCsv(raw);
    expect(rows.map((row) => row.id)).toEqual(["acme-engineer", "acme-engineer-2"]);
    expect(warnings.join(" ")).toMatch(/invalid URL/);
  });
});

describe("util and latex", () => {
  it("slugifies and escapes", () => {
    expect(slugify("Senior Engineer (Remote)")).toBe("senior-engineer-remote");
    expect(escapeLatex("A & B_1")).toBe("A \\& B\\_1");
  });

  it("renders simple template slots and conditionals", () => {
    const template = "Hi {{ name }}{% if github %} / {{ github }}{% endif %}";
    expect(renderTemplate(template, { name: "A & B", github: "user" })).toBe("Hi A \\& B / user");
    expect(renderTemplate(template, { name: "A", github: "" })).toBe("Hi A");
  });
});
