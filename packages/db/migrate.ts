import { Pool } from "pg";
import { migrate } from "./src/migrate";
const url = process.env.DATABASE_URL;
if (!url)
  throw new Error(
    "DATABASE_URL is required. Run with --env-file=.env or export it.",
  );
const pool = new Pool({ connectionString: url });
try {
  await migrate(pool);
  console.log("Database migrations applied.");
} finally {
  await pool.end();
}
