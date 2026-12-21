import { expect, it } from "vitest";
import { publicConfig } from "../src/data/config";
it("fails closed for missing, placeholder, secret and unsafe frontend configuration", () => {
  expect(publicConfig()).toBeNull();
  expect(
    publicConfig("https://YOUR-PROJECT.supabase.co", "YOUR-KEY"),
  ).toBeNull();
  expect(
    publicConfig("https://test.supabase.co", "sb_secret_not-for-browser"),
  ).toBeNull();
  expect(
    publicConfig(
      "https://test.supabase.co",
      `a.${btoa(JSON.stringify({ role: "service_role" }))}.c`,
    ),
  ).toBeNull();
  expect(publicConfig("http://example.com", "sb_publishable_test")).toBeNull();
  expect(publicConfig("ftp://localhost", "sb_publishable_test")).toBeNull();
  expect(publicConfig("https://test.supabase.co", "malformed-key")).toBeNull();
});
it("accepts public credentials and localhost development", () => {
  expect(
    publicConfig("https://test.supabase.co", "sb_publishable_test"),
  ).not.toBeNull();
  expect(
    publicConfig(
      "http://127.0.0.1:54321",
      `a.${btoa(JSON.stringify({ role: "anon" }))}.c`,
    ),
  ).not.toBeNull();
});
