import {
  accountViewSchema,
  appleHealthBatchSchema,
  appleHealthConnectionChangeSchema,
  appleHealthConnectionViewSchema,
  appleHealthMovementViewSchema,
  appleHealthSleepViewSchema,
  appleHealthStatusViewSchema,
  briefRequestSchema,
  briefViewSchema,
  apiErrorSchema,
  companionCommandSchema,
  companionCommandResultSchema,
  companionDayViewSchema,
  companionSettingsSchema,
  conversationChangeSchema,
  conversationViewSchema,
  dailyContextSchema,
  dailyHistorySchema,
  inferenceContextSchema,
  mealDayViewSchema,
  mobileTelemetryAcceptedSchema,
  mobileTelemetryBatchSchema,
  sharingChangeSchema,
  sharingViewSchema,
} from "@gloups/contracts";
import { applyDecorators } from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiIncludeEndpoint,
  ApiOperation,
  ApiResponse,
} from "@nestjs/swagger";
import type { ApiOperationOptions } from "@nestjs/swagger";

export const openApiSchemas = {
  AccountView: accountViewSchema,
  ApiError: apiErrorSchema,
  AppleHealthBatch: appleHealthBatchSchema,
  AppleHealthConnectionChange: appleHealthConnectionChangeSchema,
  AppleHealthConnectionView: appleHealthConnectionViewSchema,
  AppleHealthMovementView: appleHealthMovementViewSchema,
  AppleHealthSleepView: appleHealthSleepViewSchema,
  AppleHealthStatusView: appleHealthStatusViewSchema,
  BriefRequest: briefRequestSchema,
  BriefView: briefViewSchema,
  CompanionCommand: companionCommandSchema,
  CompanionCommandResult: companionCommandResultSchema,
  CompanionDayView: companionDayViewSchema,
  CompanionSettings: companionSettingsSchema,
  ConversationChange: conversationChangeSchema,
  ConversationView: conversationViewSchema,
  DailyContext: dailyContextSchema,
  DailyHistory: dailyHistorySchema,
  InferenceContext: inferenceContextSchema,
  MealDayView: mealDayViewSchema,
  MobileTelemetryAccepted: mobileTelemetryAcceptedSchema,
  MobileTelemetryBatch: mobileTelemetryBatchSchema,
  SharingChange: sharingChangeSchema,
  SharingView: sharingViewSchema,
};

export const apiSchemaRef = (name: keyof typeof openApiSchemas) => ({
  $ref: `#/components/schemas/${name}`,
});

export const ApiContractOperation = (options: ApiOperationOptions) =>
  applyDecorators(ApiIncludeEndpoint(), ApiOperation(options));

export const ApiErrorResponses = (...statuses: number[]) =>
  applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({
        description: "Request failed",
        schema: apiSchemaRef("ApiError"),
        status,
      })
    )
  );

export const ApiAccountAccess = () =>
  applyDecorators(
    ApiCookieAuth("session"),
    ApiErrorResponses(400, 401, 403, 503)
  );
