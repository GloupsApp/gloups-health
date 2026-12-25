import { AiCode, AiFailure } from '@gloups/domain/Ai/Failure';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import type { AiError } from 'effect/ai';

/** What the provider's refusal means to the person waiting. */
function codeOf(reason: AiError.AiErrorReason['_tag']): AiCode {
  switch (reason) {
    case 'RateLimitError':
    case 'QuotaExhaustedError':
      return 'ai_rate_limited';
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
  return AiFailure.make({ code: Option.getOrElse(said, () => codeOf(reason._tag)) });
};

const typeOf = Schema.decodeUnknownOption(Schema.Struct({ type: Schema.String }));

function codeOfEvent(type: string | undefined): AiCode {
  switch (type) {
    case 'rate_limit_error':
    case 'billing_error':
      return 'ai_rate_limited';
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
