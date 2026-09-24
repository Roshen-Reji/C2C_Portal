/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as coding from "../coding.js";
import type * as content from "../content.js";
import type * as geminiEval from "../geminiEval.js";
import type * as http from "../http.js";
import type * as manualUpdatePoints from "../manualUpdatePoints.js";
import type * as migrations from "../migrations.js";
import type * as password from "../password.js";
import type * as points from "../points.js";
import type * as recalculatePoints from "../recalculatePoints.js";
import type * as setupAdmin from "../setupAdmin.js";
import type * as submissions from "../submissions.js";
import type * as tempLookup from "../tempLookup.js";
import type * as tempLookup2 from "../tempLookup2.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  coding: typeof coding;
  content: typeof content;
  geminiEval: typeof geminiEval;
  http: typeof http;
  manualUpdatePoints: typeof manualUpdatePoints;
  migrations: typeof migrations;
  password: typeof password;
  points: typeof points;
  recalculatePoints: typeof recalculatePoints;
  setupAdmin: typeof setupAdmin;
  submissions: typeof submissions;
  tempLookup: typeof tempLookup;
  tempLookup2: typeof tempLookup2;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
