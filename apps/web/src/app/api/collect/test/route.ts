import type { NextRequest } from "next/server";
import { collect } from "../handler";

export { OPTIONS } from "../handler";

export function POST(request: NextRequest) {
  return collect(request, "test");
}
