import "dotenv/config";
import bcrypt from "bcryptjs";
import readline from "readline";
import path from "path";
import fs from "fs-extra";

const DATA_DIR = path.join(process.cwd(), ".data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const DEFAULT_ADMIN_USERNAME = "GAMING_XBM2K";
const DEFAULT_ADMIN_EMAIL = "gamingxbm2k89766@gmail.com";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (question: string) => new Promise<string>((resolve) => rl.question(question, resolve));

async function main() {
  fs.ensureDirSync(DATA_DIR);
  if (!fs.existsSync(USERS_FILE)) fs.writeFileSync(USERS_FILE, "[]");

  console.log("=== GAMING XBM2K Panel Admin Setup ===");
  const usernameInput = (await ask(`Admin username [${DEFAULT_ADMIN_USERNAME}]: `)).trim();
  const emailInput = (await ask(`Admin Gmail [${DEFAULT_ADMIN_EMAIL}]: `)).trim();
  const username = usernameInput || DEFAULT_ADMIN_USERNAME;
  const email = (emailInput || DEFAULT_ADMIN_EMAIL).toLowerCase();
  const password = await ask("Admin password (input is not saved in source code): ");

  if (username.length < 3 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    console.error("Use a username (3+ chars), valid email, and password (8+ chars).");
    rl.close(); process.exitCode = 1; return;
  }

  const users = await fs.readJson(USERS_FILE);
  const existingIndex = users.findIndex((u: any) =>
    (u.username && u.username.toLowerCase() === username.toLowerCase()) ||
    (u.email && u.email.toLowerCase() === email)
  );
  const hashedPassword = await bcrypt.hash(password, 12);

  if (existingIndex >= 0) {
    users[existingIndex] = {
      ...users[existingIndex], username, email, password: hashedPassword,
      role: "admin", passwordVersion: (users[existingIndex].passwordVersion || 0) + 1
    };
    console.log("Administrator account updated. Existing Google login remains linked to this email if already connected.");
  } else {
    users.push({
      id: "admin-" + Date.now(), username, email, password: hashedPassword,
      role: "admin", passwordVersion: 0, createdAt: new Date().toISOString()
    });
    console.log("Administrator account created.");
  }

  await fs.writeJson(USERS_FILE, users, { spaces: 2 });
  rl.close();
}

main().catch((error) => { console.error("Admin setup failed:", error); rl.close(); process.exit(1); });
