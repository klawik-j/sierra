// API response shapes (`*Dto`) live with their feature. Dates are ISO strings; calendar days are `YYYY-MM-DD`.

/** One rejected input field, e.g. `{ path: "details.year", code: "too_small", origin: "number", minimum: 1900 }`. */
export interface ValidationIssue {
  path: string;
  code: string;
  origin?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
}

export interface ApiErrorBody {
  error: string;
  message: string;
  /** Present when `error` is "validation". */
  issues?: ValidationIssue[];
}

export interface OkDto {
  ok: true;
}

export interface IdDto {
  id: string;
}
