import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const required = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "RLS_USER_A_EMAIL",
  "RLS_USER_A_PASSWORD",
  "RLS_USER_B_EMAIL",
  "RLS_USER_B_PASSWORD",
];
if (required.some((key) => !process.env[key])) {
  console.error("Missing RLS test environment. See docs/SUPABASE.md.");
  process.exit(1);
}
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const make = () =>
  createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_PUBLISHABLE_KEY,
    options,
  );
const a = make(),
  b = make(),
  anonymous = make();
const day = "1900-01-01";
let uidA,
  uidB,
  insertedA = false,
  insertedB = false;
try {
  const login = async (client, label) => {
    const { data, error } = await client.auth.signInWithPassword({
      email: process.env[`RLS_USER_${label}_EMAIL`],
      password: process.env[`RLS_USER_${label}_PASSWORD`],
    });
    assert.equal(error, null, `Test user ${label} could not sign in`);
    return data.user.id;
  };
  uidA = await login(a, "A");
  uidB = await login(b, "B");
  assert.notEqual(uidA, uidB, "Use two independent accounts");
  for (const client of [a, b]) {
    const result = await client.rpc("get_or_create_journal_timezone", {
      requested_timezone: "Europe/London",
    });
    assert.equal(result.error, null, "Account timezone initialization");
    assert.equal(typeof result.data, "string");
  }
  const hiddenSettings = await b
    .from("journal_settings")
    .select("timezone")
    .eq("user_id", uidA);
  assert.equal(hiddenSettings.error, null);
  assert.equal(hiddenSettings.data.length, 0, "B cannot read A settings");
  const serverDate = await a.rpc("journal_today");
  assert.equal(serverDate.error, null);
  const tomorrowDate = new Date(serverDate.data + "T12:00:00Z");
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
  assert.ok(
    (
      await a.from("mood_entries").insert({
        user_id: uidA,
        day: tomorrowDate.toISOString().slice(0, 10),
        mood: "green",
      })
    ).error,
    "Server denies future dates",
  );
  assert.ok(
    (
      await a
        .from("journal_settings")
        .update({ timezone: "Pacific/Kiritimati" })
        .eq("user_id", uidA)
    ).error,
    "Account timezone stays stable",
  );

  for (const [client, uid] of [
    [a, uidA],
    [b, uidB],
  ]) {
    const result = await client
      .from("mood_entries")
      .select("day")
      .eq("user_id", uid)
      .eq("day", day);
    assert.equal(result.error, null, "Schema must be available");
    assert.equal(
      result.data.length,
      0,
      "Fixture date already exists; use empty disposable accounts",
    );
  }
  const ownA = {
    user_id: uidA,
    day,
    mood: "amber",
    note: "Synthetic RLS fixture",
  };
  const ownB = { ...ownA, user_id: uidB, mood: "red" };
  assert.equal(
    (await a.from("mood_entries").insert(ownA)).error,
    null,
    "A insert",
  );
  insertedA = true;
  assert.equal(
    (await b.from("mood_entries").insert(ownB)).error,
    null,
    "B insert",
  );
  insertedB = true;
  const hidden = await b.from("mood_entries").select("day").eq("user_id", uidA);
  assert.equal(hidden.error, null);
  assert.equal(hidden.data.length, 0, "B cannot read A");
  assert.ok(
    (await b.from("mood_entries").insert({ ...ownA, day: "1900-01-02" })).error,
    "B cannot insert for A",
  );
  const updateOther = await b
    .from("mood_entries")
    .update({ mood: "green" })
    .eq("user_id", uidA)
    .eq("day", day)
    .select("day");
  assert.equal(updateOther.error, null);
  assert.equal(updateOther.data.length, 0, "B cannot update A");
  const removeOther = await b
    .from("mood_entries")
    .delete()
    .eq("user_id", uidA)
    .eq("day", day)
    .select("day");
  assert.equal(removeOther.error, null);
  assert.equal(removeOther.data.length, 0, "B cannot delete A");
  assert.ok(
    (await a.from("mood_entries").update({ user_id: uidB }).eq("day", day))
      .error,
    "Owner replacement denied",
  );
  assert.ok(
    (await a.from("mood_entries").insert(ownA)).error,
    "Duplicate day denied",
  );
  assert.ok(
    (await a.from("mood_entries").update({ mood: "blue" }).eq("day", day))
      .error,
    "Unknown mood denied",
  );
  assert.ok(
    (
      await a
        .from("mood_entries")
        .update({ note: "x".repeat(281) })
        .eq("day", day)
    ).error,
    "Overlength note denied",
  );
  const first = await a
    .from("mood_entries")
    .update({ mood: "green" })
    .eq("day", day)
    .eq("revision", 1)
    .select("revision");
  assert.equal(first.error, null);
  assert.equal(first.data[0].revision, 2, "Server advances revision");
  const stale = await a
    .from("mood_entries")
    .update({ mood: "red" })
    .eq("day", day)
    .eq("revision", 1)
    .select("revision");
  assert.equal(stale.error, null);
  assert.equal(stale.data.length, 0, "Stale edit rejected");
  for (const operation of [
    anonymous.from("mood_entries").select("day").eq("day", day),
    anonymous.from("mood_entries").insert(ownA),
    anonymous
      .from("mood_entries")
      .update({ mood: "red" })
      .eq("day", day)
      .select("day"),
    anonymous.from("mood_entries").delete().eq("day", day).select("day"),
  ]) {
    const result = await operation;
    assert.ok(
      result.error || (Array.isArray(result.data) && result.data.length === 0),
      "Anonymous operation denied",
    );
  }
  console.log(
    "PASS: direct API owner isolation, constraints, revision concurrency and anonymous access.",
  );
} catch {
  console.error(
    "FAIL: direct API RLS verification. No journal contents or credentials logged.",
  );
  process.exitCode = 1;
} finally {
  for (const [client, uid, created] of [
    [a, uidA, insertedA],
    [b, uidB, insertedB],
  ]) {
    if (created) {
      const result = await client
        .from("mood_entries")
        .delete()
        .eq("user_id", uid)
        .eq("day", day);
      if (result.error) {
        console.error(
          "Fixture cleanup failed; inspect the disposable test accounts.",
        );
        process.exitCode = 1;
      }
    }
    await client.auth.signOut({ scope: "local" });
  }
}
