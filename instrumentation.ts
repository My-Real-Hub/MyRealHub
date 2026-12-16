import type { Instrumentation } from "next";
import { recordFailure } from "@/lib/operations/events";

// Framework requests can include confirmation links, headers and submitted fields.
// The route type is a bounded category. Leave the error and request untouched.
export const onRequestError: Instrumentation.onRequestError = async (_error, _request, context) => {
  await recordFailure(context.routeType);
};
