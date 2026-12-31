import { AiCode, AiFailure } from '@gloups/domain/Ai/Failure';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';
import type { AiError } from 'effect/ai';

/** Anthropic answers 400 `invalid_request_error` with this phrase once monthly credits hit zero. */
const LOW_CREDIT = 'credit balance is too low';

/** What the provider's refusal means to the person waiting. */
function codeOf(reason: AiError.AiErrorReason): AiCode {
  switch (reason._tag) {
    case 'RateLimitError':
      return 'ai_rate_limited';
    case 'QuotaExhaustedError':
      return 'ai_used_up';
    case 'InvalidRequestError':
      return Str.includes(Str.toLowerCase(reason.description ?? ''), LOW_CREDIT) ? 'ai_used_up' : 'ai_failed';
    case 'AuthenticationError':
      return 'ai_credential_invalid';
    case 'InternalProviderError':
    case 'NetworkError':
      return 'ai_overloaded';
    default:
      return 'ai_failed';
  }
}

const readCode = Schema.decodeUnknownOption(AiCode);

/** Workers AI's adapter gives one reason for all, and says in it the code that `workers-ai.ts` chose. */
export const failureOf = ({ reason }: AiError.AiError): AiFailure => {
  const said = reason._tag === 'UnknownError' ? readCode(reason.description) : Option.none();
  return AiFailure.make({ code: Option.getOrElse(said, () => codeOf(reason)) });
};

const typeOf = Schema.decodeUnknownOption(Schema.Struct({ type: Schema.String }));

function codeOfEvent(type: string | undefined): AiCode {
  switch (type) {
    case 'rate_limit_error':
      return 'ai_rate_limited';
    case 'billing_error':
      return 'ai_used_up';
    case 'authentication_error':
    case 'permission_error':
      return 'ai_credential_invalid';
    case 'api_error':
    case 'overloaded_error':
    case 'timeout_error':
      return 'ai_overloaded';
    default:
      return 'ai_failed';
  }
}

/** Once an answer has begun, the provider says it stops with an event: the status was already 200. */
export const failureOfEvent = (error: unknown): AiFailure =>
  AiFailure.make({ code: codeOfEvent(typeOf(error).pipe(Option.map(({ type }) => type), Option.getOrUndefined)) });
