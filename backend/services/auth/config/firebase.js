import fs from "node:fs";
import dotenv from "dotenv";
import { cert, initializeApp } from "firebase-admin";

dotenv.config();

const DEFAULT_SECRET_PATH = "/run/secrets/firebase_service_account";

function readServiceAccount() {
  const configuredPath = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
  const secretPath = configuredPath || DEFAULT_SECRET_PATH;

  let raw;

  if (configuredPath) {
    if (!fs.existsSync(configuredPath)) {
      throw new Error(
        `Firebase service account file was not found at ${configuredPath}`
      );
    }

    raw = fs.readFileSync(configuredPath, "utf8");
  } else if (fs.existsSync(DEFAULT_SECRET_PATH)) {
    raw = fs.readFileSync(DEFAULT_SECRET_PATH, "utf8");
  } else if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    // Production can provide the JSON through Azure Key Vault-backed
    // Container Apps secrets when a file mount is not available.
    raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  } else {
    throw new Error(
      `Firebase service account is not configured. Mount it at ${DEFAULT_SECRET_PATH}, set FIREBASE_SERVICE_ACCOUNT_FILE, or set FIREBASE_SERVICE_ACCOUNT.`
    );
  }

  let serviceAccount;

  try {
    serviceAccount = JSON.parse(raw);
  } catch {
    throw new Error("Firebase service account JSON is invalid");
  }

  if (
    !serviceAccount ||
    typeof serviceAccount !== "object" ||
    !serviceAccount.project_id ||
    !serviceAccount.client_email ||
    !serviceAccount.private_key
  ) {
    throw new Error(
      "Firebase service account is missing project_id, client_email, or private_key"
    );
  }

  serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");

  return serviceAccount;
}

const serviceAccount = readServiceAccount();

export const app = initializeApp({
  credential: cert(serviceAccount)
});
