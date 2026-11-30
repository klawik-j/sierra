import { rootApi } from "../../core/api";

export async function logout() {
  await rootApi.post("/api/auth/logout").catch(() => undefined);
  window.location.assign("/login");
}
