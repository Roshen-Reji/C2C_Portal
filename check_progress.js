const { ConvexHttpClient } = require("convex/browser");
const dotenv = require("dotenv");

dotenv.config({ path: ".env.local" });
const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL);

async function main() {
  // Query all user progress to find what is marked as done
  // We don't have a direct query for all progress, but we can write a tiny one in convex
}

main();
