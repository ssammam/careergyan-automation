import fs from "fs";
import path from "path";

const envPath = path.resolve(process.cwd(), ".env");
if (!fs.existsSync(envPath)) {
  console.error("Missing .env file. Copy .env.example to .env first.");
  process.exit(1);
}

const envContent = fs.readFileSync(envPath, "utf8");
const env = {};
for (const line of envContent.split("\n")) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const idx = trimmed.indexOf("=");
  if (idx !== -1) {
    env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
}

const wabaId = env.WHATSAPP_BUSINESS_ACCOUNT_ID;
const accessToken = env.WHATSAPP_ACCESS_TOKEN;

if (!wabaId || !accessToken) {
  console.error(
    "Missing WHATSAPP_BUSINESS_ACCOUNT_ID or WHATSAPP_ACCESS_TOKEN in .env"
  );
  process.exit(1);
}

async function subscribeWaba() {
  console.log(`Checking subscribed apps for CareerGyan WABA: ${wabaId}...`);
  const checkRes = await fetch(
    `https://graph.facebook.com/v19.0/${wabaId}/subscribed_apps`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const checkData = await checkRes.json();
  console.log("Current Subscribed Apps:", JSON.stringify(checkData, null, 2));

  console.log("\nSubscribing Meta App to WABA...");
  const subRes = await fetch(
    `https://graph.facebook.com/v19.0/${wabaId}/subscribed_apps`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
    }
  );
  const subData = await subRes.json();
  console.log("Subscription Result:", JSON.stringify(subData, null, 2));
}

subscribeWaba().catch((err) => {
  console.error(err);
  process.exit(1);
});
