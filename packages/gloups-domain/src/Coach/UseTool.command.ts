import * as Domain from '@alchemy.run/domain';

import { CoachTool } from '../Ai/CoachVoice.ts';
import { Attempt } from '../Day/limits.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

export class ToolUsed extends Domain.Event('ToolUsed', { tool: CoachTool }) {}

/** Says what the coach is at: only the server sends it. */
export class UseTool extends Domain.Command('UseTool', {
  input: { turn: TurnId, attempt: Attempt, tool: CoachTool },
  events: [ToolUsed],
  rejects: [TurnClosed],
}) {}
