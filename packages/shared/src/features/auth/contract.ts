import type { Locale } from "../../core/enums";
import type { OkDto } from "../../core/types";
import type { LoginInput, PasswordInput, ProfileInput, RegisterInput } from "./schemas";
import type { MeDto } from "./types";

/** Endpoints outside a farm; the key holds the whole path. */
export interface AuthRootRoutes {
  "GET /api/auth/config": { res: { allowSignup: boolean } };
  "POST /api/auth/register": { body: RegisterInput & { locale?: Locale }; res: OkDto };
  "POST /api/auth/login": { body: LoginInput; res: OkDto };
  "POST /api/auth/logout": { res: OkDto };
  "GET /api/me": { res: MeDto };
  "PATCH /api/me": { body: ProfileInput; res: OkDto };
  "POST /api/me/password": { body: PasswordInput; res: OkDto };
}
