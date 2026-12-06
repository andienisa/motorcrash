import { guardPage } from "./auth-guard.js";

const rootEl = document.getElementById("page-root");
const rawRoles = rootEl ? rootEl.dataset.allowedRoles || "" : "";
const allowedRoles = rawRoles
  .split(",")
  .map((role) => role.trim())
  .filter(Boolean);

guardPage(allowedRoles);
