/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  GenerateContentConfig,
  PartListUnion,
  Content,
  Tool,
  GenerateContentResponse,
} from '@google/genai';
// Gemmo: runtime values come from genaiRuntime, so the SDK is not bundled.
import { createUserContent } from './genaiRuntime.js';
import path from 'node:path'; // Gemmo: keep recovery targets inside the workspace.
import { partListUnionToString } from './geminiRequest.js';
import {
  getDirectoryContextString,
  getInitialChatHistory,
} from '../utils/environmentContext.js';
import {
  CompressionStatus,
  Turn,
  GeminiEventType,
  type ServerGeminiStreamEvent,
  type ChatCompressionInfo,
} from './turn.js';
import type { Config } from '../config/config.js';
import { type AgentLoopContext } from '../config/agent-loop-context.js';
import { getCoreSystemPrompt } from './prompts.js';
import { checkNextSpeaker } from '../utils/nextSpeakerChecker.js';
import { reportError } from '../utils/errorReporting.js';
import { GeminiChat } from './geminiChat.js';
import {
  retryWithBackoff,
  type RetryAvailabilityContext,
} from '../utils/retry.js';
import type { ValidationRequiredError } from '../utils/googleQuotaErrors.js';
import { getErrorMessage, isAbortError } from '../utils/errors.js';
import { getActiveContextWindow, tokenLimit } from './tokenLimits.js';
import type {
  ChatRecordingService,
  ResumedSessionData,
} from '../services/chatRecordingService.js';
import type { ContentGenerator } from './contentGenerator.js';
import { LoopDetectionService } from '../services/loopDetectionService.js';
import {
  ChatCompressionService,
  fixedPromptCost,
  localReplyReserve,
  truncateHistoryToBudget,
} from '../context/chatCompressionService.js';
import { ReadLedger } from '../context/readLedger.js';
import { AgentHistoryProvider } from '../context/agentHistoryProvider.js';
import type { ContextManager } from '../context/contextManager.js';
import type { HistoryTurn } from './agentChatHistory.js';
import { logNextSpeakerCheck } from '../telemetry/loggers.js';
import type {
  DefaultHookOutput,
  AfterAgentHookOutput,
} from '../hooks/types.js';
import { NextSpeakerCheckEvent, LlmRole } from '../telemetry/types.js';
import { uiTelemetryService } from '../telemetry/uiTelemetry.js';
import { handleFallback } from '../fallback/handler.js';
import type { RoutingContext } from '../routing/routingStrategy.js';
import { debugLogger } from '../utils/debugLogger.js';
import type { ModelConfigKey } from '../services/modelConfigService.js';
import { ToolOutputMaskingService } from '../context/toolOutputMaskingService.js';
import {
  calculateRequestTokenCount,
  estimateTokenCountSync,
  MSG_OVERHEAD_TOKENS,
} from '../utils/tokenCalculation.js';
import {
  applyModelSelection,
  createAvailabilityContextProvider,
} from '../availability/policyHelpers.js';
import { getDisplayString, resolveModel } from '../config/models.js';
import { partToString } from '../utils/partUtils.js';
import { randomUUID } from 'node:crypto';
import {
  coreEvents,
  CoreEvent,
  type ApprovalModeChangedPayload,
} from '../utils/events.js';
import { initializeContextManager } from '../context/initializer.js';
import {
  OpenedFiles,
  citedFilesFollowUp,
  findCitedUnreadFiles,
} from './citedFiles.js';
import {
  EDIT_TOOL_NAMES,
  GLOB_TOOL_NAME,
  GREP_TOOL_NAME,
  LS_TOOL_NAME,
  READ_FILE_TOOL_NAME,
  WRITE_FILE_TOOL_NAME,
} from '../tools/tool-names.js';
// Gemmo: recover once when an explicit new-file request produced no actions.
import {
  announcesTargetRead,
  missingRequestedFileFollowUp,
  requestedCreationPath,
  requestedEditTarget,
  requestsChange,
} from './requestedFile.js';
import { ApprovalMode } from '../policy/types.js';
// Gemmo: task-aware navigation to nested project boundaries, without file contents.
import { getTaskProjectContext } from '../utils/taskProjectContext.js';
import { PromptBudget } from './promptBudget.js';
import {
  MessageBusType,
  type ToolCallsUpdateMessage,
} from '../confirmation-bus/types.js';
import { CoreToolCallStatus } from '../scheduler/types.js';

const MAX_TURNS = 100;
// Gemmo: navigation alone is not an edit attempt. A successful read_file
// result is still required and any error permanently disqualifies recovery.
const INSPECTION_TOOLS = new Set<string>([
  READ_FILE_TOOL_NAME,
  LS_TOOL_NAME,
  GLOB_TOOL_NAME,
  GREP_TOOL_NAME,
]);

type BeforeAgentHookReturn =
  | {
      type: GeminiEventType.AgentExecutionStopped;
      value: { reason: string; systemMessage?: string };
    }
  | {
      type: GeminiEventType.AgentExecutionBlocked;
      value: { reason: string; systemMessage?: string };
    }
  | { additionalContext: string | undefined }
  | undefined;

export class GeminiClient {
  private chat?: GeminiChat;
  private sessionTurnCount = 0;

  private readonly loopDetector: LoopDetectionService;
  private readonly readLedger = new ReadLedger();
  private readonly compressionService: ChatCompressionService;
  private readonly agentHistoryProvider: AgentHistoryProvider;
  private readonly toolOutputMaskingService: ToolOutputMaskingService;
  private contextManager?: ContextManager;
  private lastPromptId: string;
  /** Gemmo: start time of the current user prompt (time budget). */
  private promptBudget?: PromptBudget;
  /**
   * Gemmo: per-prompt state for the cited-but-unopened files check
   * (see citedFiles.ts): files opened so far, the user's prompt text, and
   * whether the one allowed follow-up was already sent.
   */
  private citedFilesPromptId?: string;
  private promptOpenedFiles?: OpenedFiles;
  private promptUserText = '';
  private citedFilesChecked = false;
  /** Gemmo: a denied or attempted call must never be retried by this check. */
  private promptHadToolCalls = false;
  private requestedFileChecked = false;
  /** Gemmo: only successful inspection may precede an unfinished-edit reminder. */
  private unfinishedEdit = {
    request: '',
    read: false,
    blocked: false,
  };
  private currentSequenceModel: string | null = null;

  /**
   * At any point in this conversation, was compression triggered without
   * being forced and did it fail?
   */
  private hasFailedCompressionAttempt = false;
  // Gemmo: local diagnostic only; manual compression breaks an automatic streak.
  private previousSummaryPromptId?: string;

  constructor(private readonly context: AgentLoopContext) {
    this.loopDetector = new LoopDetectionService(this.config);
    this.compressionService = new ChatCompressionService(this.readLedger);
    this.agentHistoryProvider = new AgentHistoryProvider(
      this.config.agentHistoryProviderConfig,
      this.config,
    );
    this.toolOutputMaskingService = new ToolOutputMaskingService();
    this.lastPromptId = this.config.getSessionId();
    this.context.messageBus?.subscribe?.(
      MessageBusType.TOOL_CALLS_UPDATE,
      this.handleToolCallsUpdate,
    );

    coreEvents.on(CoreEvent.ModelChanged, this.handleModelChanged);
    coreEvents.on(CoreEvent.MemoryChanged, this.handleMemoryChanged);
    coreEvents.on(
      CoreEvent.ApprovalModeChanged,
      this.handleApprovalModeChanged,
    );
  }

  private get config(): Config {
    return this.context.config;
  }

  // Gemmo: approval UI waiting is not model/tool execution time. Scheduler
  // snapshots also handle parallel approvals and legacy confirmation flows.
  private handleToolCallsUpdate = (message: ToolCallsUpdateMessage): void => {
    this.promptBudget?.setWaiting(
      message.schedulerId,
      message.toolCalls.some(
        (call) =>
          call.request.prompt_id === this.citedFilesPromptId &&
          call.status === CoreToolCallStatus.AwaitingApproval,
      ),
    );
  };

  private handleModelChanged = () => {
    this.currentSequenceModel = null;
  };

  private handleMemoryChanged = () => {
    this.updateSystemInstruction();
  };

  private handleApprovalModeChanged = (payload: ApprovalModeChangedPayload) => {
    if (payload.sessionId === this.config.getSessionId()) {
      this.updateSystemInstruction();
    }
  };

  clearCurrentSequenceModel(): void {
    this.currentSequenceModel = null;
  }

  // Hook state to deduplicate BeforeAgent calls and track response for
  // AfterAgent
  private hookStateMap = new Map<
    string,
    {
      hasFiredBeforeAgent: boolean;
      cumulativeResponse: string;
      activeCalls: number;
      originalRequest: PartListUnion;
    }
  >();

  private async fireBeforeAgentHookSafe(
    request: PartListUnion,
    prompt_id: string,
  ): Promise<BeforeAgentHookReturn> {
    let hookState = this.hookStateMap.get(prompt_id);
    if (!hookState) {
      hookState = {
        hasFiredBeforeAgent: false,
        cumulativeResponse: '',
        activeCalls: 0,
        originalRequest: request,
      };
      this.hookStateMap.set(prompt_id, hookState);
    }

    // Increment active calls for this prompt_id
    // This is called at the start of sendMessageStream, so it acts as an entry
    // counter. We increment here, assuming this helper is ALWAYS called at
    // entry.
    hookState.activeCalls++;

    if (hookState.hasFiredBeforeAgent) {
      return undefined;
    }

    const hookOutput = await this.config
      .getHookSystem()
      ?.fireBeforeAgentEvent(partToString(request));
    hookState.hasFiredBeforeAgent = true;

    if (hookOutput?.shouldStopExecution()) {
      return {
        type: GeminiEventType.AgentExecutionStopped,
        value: {
          reason: hookOutput.getEffectiveReason(),
          systemMessage: hookOutput.systemMessage,
        },
      };
    }

    if (hookOutput?.isBlockingDecision()) {
      return {
        type: GeminiEventType.AgentExecutionBlocked,
        value: {
          reason: hookOutput.getEffectiveReason(),
          systemMessage: hookOutput.systemMessage,
        },
      };
    }

    const additionalContext = hookOutput?.getAdditionalContext();
    if (additionalContext) {
      return { additionalContext };
    }
    return undefined;
  }

  private async fireAfterAgentHookSafe(
    currentRequest: PartListUnion,
    prompt_id: string,
    turn?: Turn,
    stopHookActive: boolean = false,
  ): Promise<DefaultHookOutput | undefined> {
    const hookState = this.hookStateMap.get(prompt_id);
    // Only fire on the outermost call (when activeCalls is 1)
    if (!hookState || (hookState.activeCalls !== 1 && !stopHookActive)) {
      return undefined;
    }

    if (turn && turn.pendingToolCalls.length > 0) {
      return undefined;
    }

    const finalResponseText =
      hookState.cumulativeResponse ||
      turn?.getResponseText() ||
      '[no response text]';
    const finalRequest = hookState.originalRequest || currentRequest;

    const hookOutput = await this.config
      .getHookSystem()
      ?.fireAfterAgentEvent(
        partToString(finalRequest),
        finalResponseText,
        stopHookActive,
      );

    return hookOutput;
  }

  private updateTelemetryTokenCount() {
    if (this.chat) {
      uiTelemetryService.setLastPromptTokenCount(
        this.chat.getLastPromptTokenCount(),
      );
    }
  }

  async initialize() {
    this.chat = await this.startChat();
    this.updateTelemetryTokenCount();
  }

  private getContentGeneratorOrFail(): ContentGenerator {
    if (!this.config.getContentGenerator()) {
      throw new Error('Content generator not initialized');
    }
    return this.config.getContentGenerator();
  }

  async addHistory(content: Content) {
    this.getChat().addHistory(content);
  }

  getChat(): GeminiChat {
    if (!this.chat) {
      throw new Error('Chat not initialized');
    }
    return this.chat;
  }

  isInitialized(): boolean {
    return this.chat !== undefined;
  }

  getHistory(): readonly Content[] {
    return this.getChat().getHistory();
  }

  stripThoughtsFromHistory() {
    this.getChat().stripThoughtsFromHistory();
  }

  setHistory(history: ReadonlyArray<Content | HistoryTurn>) {
    this.getChat().setHistory(history);
    this.updateTelemetryTokenCount();
  }

  /**
   * Removes the trailing model turn when it only holds unanswered function
   * calls. See {@link GeminiChat.discardTrailingUnansweredToolCallTurn}.
   * Returns false without side effects when the chat is not initialized.
   */
  discardTrailingUnansweredToolCallTurn(): boolean {
    if (!this.isInitialized()) {
      return false;
    }
    const removed = this.getChat().discardTrailingUnansweredToolCallTurn();
    if (removed) {
      this.updateTelemetryTokenCount();
    }
    return removed;
  }

  private lastUsedModelId?: string;

  async setTools(modelId?: string): Promise<void> {
    if (!this.chat) {
      return;
    }

    if (modelId && modelId === this.lastUsedModelId) {
      return;
    }
    this.lastUsedModelId = modelId;

    const toolRegistry = this.context.toolRegistry;
    const toolDeclarations = toolRegistry.getFunctionDeclarations(modelId);
    const tools: Tool[] = [{ functionDeclarations: toolDeclarations }];
    this.getChat().setTools(tools);
  }

  async resetChat(): Promise<void> {
    this.readLedger.clear();
    this.chat = await this.startChat();
    this.updateTelemetryTokenCount();
    // Reset JIT context loaded paths so subdirectory context can be
    // re-discovered in the new session.
    await this.config.getMemoryContextManager()?.refresh();
  }

  dispose() {
    this.promptBudget?.dispose();
    this.context.messageBus?.unsubscribe?.(
      MessageBusType.TOOL_CALLS_UPDATE,
      this.handleToolCallsUpdate,
    );
    coreEvents.off(CoreEvent.ModelChanged, this.handleModelChanged);
    coreEvents.off(CoreEvent.MemoryChanged, this.handleMemoryChanged);
    coreEvents.off(
      CoreEvent.ApprovalModeChanged,
      this.handleApprovalModeChanged,
    );
  }

  async resumeChat(
    history: ReadonlyArray<Content | HistoryTurn>,
    resumedSessionData?: ResumedSessionData,
  ): Promise<void> {
    this.readLedger.clear();
    if (resumedSessionData?.filePath) {
      const previousRecordingService = this.chat?.getChatRecordingService?.();
      if (
        previousRecordingService &&
        previousRecordingService.getConversationFilePath?.() !==
          resumedSessionData.filePath
      ) {
        try {
          await previousRecordingService.deleteCurrentSessionIfNotResumableAsync?.();
        } catch {
          // Best-effort cleanup of abandoned startup-only session file
        }
      }
    }
    this.chat = await this.startChat(history, resumedSessionData);
    this.updateTelemetryTokenCount();
  }

  getChatRecordingService(): ChatRecordingService | undefined {
    return this.chat?.getChatRecordingService();
  }

  getLoopDetectionService(): LoopDetectionService {
    return this.loopDetector;
  }

  getCurrentSequenceModel(): string | null {
    return this.currentSequenceModel;
  }

  async addDirectoryContext(): Promise<void> {
    if (!this.chat) {
      return;
    }

    this.getChat().addHistory({
      role: 'user',
      parts: [{ text: await getDirectoryContextString(this.config) }],
    });
  }

  updateSystemInstruction(): void {
    if (!this.isInitialized()) {
      return;
    }

    const systemMemory = this.config.getSystemInstructionMemory();
    const systemInstruction = getCoreSystemPrompt(this.config, systemMemory);
    this.getChat().setSystemInstruction(systemInstruction);
  }

  async startChat(
    extraHistory?: ReadonlyArray<Content | HistoryTurn>,
    resumedSessionData?: ResumedSessionData,
  ): Promise<GeminiChat> {
    this.hasFailedCompressionAttempt = false;
    this.lastUsedModelId = undefined;

    const toolRegistry = this.context.toolRegistry;
    const toolDeclarations = toolRegistry.getFunctionDeclarations();
    const tools: Tool[] = [{ functionDeclarations: toolDeclarations }];

    const history = await getInitialChatHistory(this.config, extraHistory);

    try {
      const systemMemory = this.config.getSystemInstructionMemory();
      const systemInstruction = getCoreSystemPrompt(this.config, systemMemory);
      const chat = new GeminiChat(
        this.config,
        systemInstruction,
        tools,
        [...history],
        resumedSessionData,
        async (modelId: string) => {
          this.lastUsedModelId = modelId;
          const toolRegistry = this.context.toolRegistry;
          const toolDeclarations =
            toolRegistry.getFunctionDeclarations(modelId);
          return [{ functionDeclarations: toolDeclarations }];
        },
      );
      await chat.initialize(resumedSessionData, 'main');
      this.contextManager = await initializeContextManager(
        this.config,
        chat,
        this.lastPromptId,
      );
      return chat;
    } catch (error) {
      // Gemmo: inference is local Ollama, not the Gemini API.
      await reportError(
        error,
        'Error initializing the chat session.',
        [...history],
        'startChat',
      );
      throw new Error(`Failed to initialize chat: ${getErrorMessage(error)}`);
    }
  }

  private _getActiveModelForCurrentTurn(): string {
    if (this.currentSequenceModel) {
      return this.currentSequenceModel;
    }

    // Availability logic: The configured model is the source of truth,
    // including any permanent fallbacks (config.setModel) or manual overrides.
    return resolveModel(
      this.config.getActiveModel(),
      this.config.getGemini31LaunchedSync?.() ?? false,
      false,
      this.config.getHasAccessToPreviewModel?.() ?? true,
      this.config,
      this.config.hasGemini35FlashGAAccess?.() ?? false,
    );
  }

  private async *processTurn(
    request: PartListUnion,
    signal: AbortSignal,
    prompt_id: string,
    boundedTurns: number,
    displayContent?: PartListUnion,
  ): AsyncGenerator<ServerGeminiStreamEvent, Turn> {
    // Re-initialize turn (it was empty before if in loop, or new instance)
    let turn = new Turn(this.getChat(), prompt_id);

    this.sessionTurnCount++;
    if (
      this.config.getMaxSessionTurns() > 0 &&
      this.sessionTurnCount > this.config.getMaxSessionTurns()
    ) {
      yield { type: GeminiEventType.MaxSessionTurns };
      return turn;
    }

    if (!boundedTurns) {
      return turn;
    }

    // Gemmo: bound the wall-clock time of one prompt's agent loop. Local
    // models can be slow; a runaway tool loop must not run unattended for
    // hours. Checked before every model turn, so the current tool batch
    // finishes but no new inference starts once the budget is spent.
    const budgetMs = this.config.getMaxPromptDurationMs?.() ?? 0;
    const timeLimitEvent = (): ServerGeminiStreamEvent | undefined => {
      if (!(budgetMs > 0 && this.promptBudget?.expired)) return undefined;
      return {
        type: GeminiEventType.AgentExecutionStopped,
        value: {
          reason: `Stopped: this task exceeded its ${Math.round(budgetMs / 60_000)}-minute time budget (setting model.maxRunMinutes).`,
        },
      };
    };
    const initialTimeLimit = timeLimitEvent();
    if (initialTimeLimit) {
      yield initialTimeLimit;
      return turn;
    }

    // Check for context window overflow
    const modelForLimitCheck = this._getActiveModelForCurrentTurn();

    let currentBaseUnits = 0;
    let apiHistoryOverride: Content[] | undefined = undefined;

    if (this.config.getContextManagementConfig().enabled) {
      if (this.contextManager) {
        const rawPendingRequest = createUserContent(request);
        const pendingRequest = {
          id: randomUUID(),
          content: rawPendingRequest,
        };
        const {
          history: newHistory,
          apiHistory,
          pendingApiHistory,
          baseUnits,
        } = await this.contextManager.renderHistory(
          pendingRequest,
          undefined,
          signal,
        );

        currentBaseUnits = baseUnits;

        // Use the PROCESSED pending content if available (e.g. if cleaned or distilled)
        const finalPendingContent =
          pendingApiHistory.length > 0
            ? pendingApiHistory[0]
            : rawPendingRequest;

        // Late-bind the prompt: Append the active request to the managed history
        // only for the purpose of the upcoming API call.
        apiHistoryOverride = [...apiHistory, finalPendingContent];

        this.getChat().setHistory(newHistory);

        // Use the original request for display/recording,
        // but the processed one for the API and durable history.
        displayContent = rawPendingRequest.parts || [];
        request = finalPendingContent.parts || [];
      } else {
        const newHistory = await this.agentHistoryProvider.manageHistory(
          this.getHistory(),
          signal,
        );
        if (newHistory.length !== this.getHistory().length) {
          this.getChat().setHistory(newHistory);
        }
      }
    } else {
      const compressed = await this.tryCompressChat(prompt_id, false, signal);

      if (compressed.compressionStatus === CompressionStatus.COMPRESSED) {
        yield { type: GeminiEventType.ChatCompressed, value: compressed };
      }
    }

    // Gemmo: compression may have consumed the remaining time or been cancelled.
    // A fail-soft summary must never start new inference past these limits.
    if (signal.aborted) {
      const stopped = timeLimitEvent();
      if (stopped) yield stopped;
      else yield { type: GeminiEventType.UserCancelled };
      return turn;
    }
    const postCompressionTimeLimit = timeLimitEvent();
    if (postCompressionTimeLimit) {
      yield postCompressionTimeLimit;
      return turn;
    }

    const contextLimit = tokenLimit(modelForLimitCheck);
    // The latest usage prompt count predates the model's response. Locally,
    // that response becomes part of the next prompt, so include its reported
    // completion tokens before adding the incoming request.
    const previousCompletionTokenCount =
      getActiveContextWindow() === undefined
        ? 0
        : (this.getChat().getLastCompletionTokenCount?.() ?? 0);
    let remainingTokenCount =
      contextLimit -
      this.getChat().getLastPromptTokenCount() -
      previousCompletionTokenCount;

    // Gemmo: preserve prior prompt accounting; setHistory counts only history.
    const beforeMasking = this.getHistory();
    remainingTokenCount += await this.tryMaskToolOutputs(beforeMasking);

    // Estimate tokens. For text-only requests, we estimate based on character length.
    // For requests with non-text parts (like images, tools), we use the countTokens API.
    let estimatedRequestTokenCount = await calculateRequestTokenCount(
      request,
      this.getContentGeneratorOrFail(),
      modelForLimitCheck,
    );

    // Gemmo: aim to leave generation room after a tool result by reclaiming
    // older output first. This is a soft target: never reject an otherwise
    // fitting turn or shorten a new result merely to meet the reserve.
    const localHistory =
      getActiveContextWindow() !== undefined &&
      !this.config.getContextManagementConfig().enabled;
    const last = beforeMasking.at(-1);
    const reserve =
      localHistory &&
      last?.role === 'model' &&
      last.parts?.some((part) => part.functionCall) &&
      createUserContent(request).parts?.some((part) => part.functionResponse)
        ? localReplyReserve()
        : 0;
    // Gemmo: deterministic recovery, with no extra summary call or recursive turn.
    // Managed API history has its own budget/override and must not be rewritten here.
    let recoveredHistory: Content[] | undefined;
    if (
      localHistory &&
      estimatedRequestTokenCount + reserve > remainingTokenCount
    ) {
      const history = this.getHistory();
      const parts = history.flatMap((content) => content.parts ?? []);
      const toolTokens = estimateTokenCountSync(
        parts.filter((part) => !!part.functionResponse),
      );
      const hardBudget =
        toolTokens + remainingTokenCount - estimatedRequestTokenCount;
      const toolBudget =
        hardBudget > reserve ? hardBudget - reserve : hardBudget;
      // If user text/fixed overhead alone cannot fit, keep history untouched.
      if (toolTokens > 0 && toolBudget > 0) {
        const truncated = await truncateHistoryToBudget(history, this.config, {
          toolTokens: toolBudget,
          // Leave space for the offloaded-output notice and additional results.
          maxOutputChars: Math.min(
            this.config.getTruncateToolOutputThreshold(),
            Math.max(1, Math.floor(toolBudget * 2)),
          ),
        });
        const truncatedTokens = estimateTokenCountSync(
          truncated.flatMap((content) => content.parts ?? []),
        );
        const saved = estimateTokenCountSync(parts) - truncatedTokens;
        const recoveredRemaining = Math.min(
          contextLimit - truncatedTokens,
          remainingTokenCount + saved,
        );
        if (saved > 0 && estimatedRequestTokenCount <= recoveredRemaining) {
          recoveredHistory = truncated;
          remainingTokenCount = recoveredRemaining;
        }
      }

      // Gemmo: a first large tool result is still pending, so history reduction
      // cannot help it. Offload only tool responses, preserving user text and
      // call IDs; count the notice too, and stop if this single pass cannot fit.
      if (estimatedRequestTokenCount > remainingTokenCount) {
        const pending = createUserContent(request);
        const pendingToolTokens = estimateTokenCountSync(
          (pending.parts ?? []).filter((part) => !!part.functionResponse),
        );
        const pendingHardBudget =
          pendingToolTokens + remainingTokenCount - estimatedRequestTokenCount;
        const pendingToolBudget =
          pendingHardBudget > reserve
            ? pendingHardBudget - reserve
            : pendingHardBudget;
        if (pendingToolTokens > 0 && pendingToolBudget > 0) {
          const [bounded] = await truncateHistoryToBudget(
            [pending],
            this.config,
            {
              toolTokens: pendingToolBudget,
              maxOutputChars: Math.min(
                this.config.getTruncateToolOutputThreshold(),
                Math.max(1, Math.floor(pendingToolBudget * 2)),
              ),
            },
          );
          const boundedRequest = bounded.parts ?? [];
          const boundedTokens = await calculateRequestTokenCount(
            boundedRequest,
            this.getContentGeneratorOrFail(),
            modelForLimitCheck,
          );
          if (
            boundedTokens < estimatedRequestTokenCount &&
            boundedTokens <= remainingTokenCount
          ) {
            request = boundedRequest;
            estimatedRequestTokenCount = boundedTokens;
          }
        }
      }
    }

    // Gemmo: token estimation and truncation also consume the prompt's budget.
    signal.throwIfAborted();
    const postRecoveryTimeLimit = timeLimitEvent();
    if (postRecoveryTimeLimit) {
      yield postRecoveryTimeLimit;
      return turn;
    }
    if (recoveredHistory) {
      this.getChat().setHistory(recoveredHistory);
      this.updateTelemetryTokenCount();
    }

    if (estimatedRequestTokenCount > remainingTokenCount) {
      yield {
        type: GeminiEventType.ContextWindowWillOverflow,
        value: { estimatedRequestTokenCount, remainingTokenCount },
      };
      return turn;
    }

    // Gemmo: no IDE companion, so no editor context is injected here.

    // Re-initialize turn with fresh history
    turn = new Turn(this.getChat(), prompt_id);

    const loopResult = await this.loopDetector.turnStarted(signal);
    if (loopResult.count > 1) {
      yield { type: GeminiEventType.LoopDetected };
      return turn;
    } else if (loopResult.count === 1) {
      if (boundedTurns <= 1) {
        yield { type: GeminiEventType.MaxSessionTurns };
        return turn;
      }
      return yield* this._recoverFromLoop(
        loopResult,
        signal,
        prompt_id,
        boundedTurns,
        displayContent,
      );
    }

    const history = this.getChat().getHistory(/*curated=*/ true);
    // Gemmo: attach optional feedback to a completed exchange, never in
    // place of the result or as a recursive turn. It must fit without
    // offloading any extra output or changing managed history.
    if (localHistory) {
      this.readLedger.record(history.at(-1), request);
      const progress = this.loopDetector.fileProgressHint(
        history.at(-1),
        request,
      );
      // Gemmo: a second window of unchanged results can use the same one
      // reminder as a premature final answer. Only spend it if it fits.
      const stalledEdit = this.loopDetector.stalledReads
        ? this.pendingEditTarget(boundedTurns)
        : undefined;
      const hint = stalledEdit?.direct
        ? `Repeated inspection has returned no new information. The requested change to \`${stalledEdit.file}\` is still pending. Check only missing information and continue the requested work using normal tools and approvals, or explain the blocker. Do not retry denied actions.`
        : progress;
      if (hint) {
        const feedback = { text: hint };
        const cost =
          estimateTokenCountSync([feedback]) + MSG_OVERHEAD_TOKENS + 1;
        if (estimatedRequestTokenCount + cost <= remainingTokenCount) {
          if (stalledEdit?.direct) this.requestedFileChecked = true;
          request = [
            ...(Array.isArray(request) ? request : [request]),
            feedback,
          ];
          uiTelemetryService.recordFileProgressHint();
          debugLogger.debug('Gemmo: added a file-progress reminder.');
        }
      }
    }

    const routingContext: RoutingContext = {
      history,
      request,
      signal,
      requestedModel: this.config.getModel(),
    };

    let modelToUse: string;

    // Determine Model (Stickiness vs. Routing)
    if (this.currentSequenceModel) {
      modelToUse = this.currentSequenceModel;
    } else {
      const router = this.config.getModelRouterService();
      const decision = await router.route(routingContext);
      modelToUse = decision.model;
    }

    // availability logic
    const modelConfigKey: ModelConfigKey = {
      model: modelToUse,
      isChatModel: true,
    };
    const { model: finalModel } = applyModelSelection(
      this.config,
      modelConfigKey,
      { consumeAttempt: false },
    );
    modelToUse = finalModel;

    if (!signal.aborted && !this.currentSequenceModel) {
      yield { type: GeminiEventType.ModelInfo, value: modelToUse };
    }
    this.currentSequenceModel = modelToUse;

    // Update tools with the final modelId to ensure model-dependent descriptions are used.
    await this.setTools(modelToUse);

    const resultStream = turn.run(modelConfigKey, request, signal, {
      displayContent,
      role: LlmRole.MAIN,
      apiHistoryOverride,
    });
    let isError = false;

    let loopDetectedAbort = false;
    let loopRecoverResult: { detail?: string } | undefined;
    for await (const event of resultStream) {
      const stopped = timeLimitEvent();
      if (stopped) {
        yield stopped;
        return turn;
      }
      const loopResult = this.loopDetector.addAndCheck(event);
      if (loopResult.count > 1) {
        yield { type: GeminiEventType.LoopDetected };
        loopDetectedAbort = true;
        break;
      } else if (loopResult.count === 1) {
        if (boundedTurns <= 1) {
          yield { type: GeminiEventType.MaxSessionTurns };
          loopDetectedAbort = true;
          break;
        }
        loopRecoverResult = loopResult;
        break;
      }
      yield event;

      if (event.type === GeminiEventType.Finished && this.contextManager) {
        const usageMetadata = event.value.usageMetadata;
        if (usageMetadata && usageMetadata.promptTokenCount !== undefined) {
          this.contextManager.getEnvironment().eventBus.emitTokenGroundTruth({
            actualTokens: usageMetadata.promptTokenCount,
            promptBaseUnits: currentBaseUnits,
          });
        }
      }
      this.updateTelemetryTokenCount();
      if (event.type === GeminiEventType.Error) {
        isError = true;
      }
    }

    if (loopDetectedAbort) {
      return turn;
    }

    if (loopRecoverResult) {
      return yield* this._recoverFromLoop(
        loopRecoverResult,
        signal,
        prompt_id,
        boundedTurns,
        displayContent,
      );
    }
    if (isError) {
      return turn;
    }

    // Gemmo: remember which files this prompt has opened.
    for (const call of turn.pendingToolCalls) {
      this.promptHadToolCalls = true;
      // Gemmo: never resume after an edit, shell call, denial or other action.
      if (!INSPECTION_TOOLS.has(call.name)) this.unfinishedEdit.blocked = true;
      this.promptOpenedFiles?.record(call.name, call.args);
    }

    // Update cumulative response in hook state
    // We do this immediately after the stream finishes for THIS turn.
    const hooksEnabled = this.config.getEnableHooks();
    if (hooksEnabled) {
      const responseText = turn.getResponseText() || '';
      const hookState = this.hookStateMap.get(prompt_id);
      if (hookState && responseText) {
        // Append with newline if not empty
        hookState.cumulativeResponse = hookState.cumulativeResponse
          ? `${hookState.cumulativeResponse}\n${responseText}`
          : responseText;
      }
    }

    if (!turn.pendingToolCalls.length && signal && !signal.aborted) {
      // Gemmo: share one recovery budget; all tools still use the scheduler.
      const creationFollowUp =
        this.requestedFileFollowUpFor(turn, boundedTurns) ??
        this.unfinishedEditFollowUpFor(turn, boundedTurns);
      if (creationFollowUp) {
        this.requestedFileChecked = true;
        return yield* this.sendMessageStream(
          [{ text: creationFollowUp }],
          signal,
          prompt_id,
          boundedTurns - 1,
          displayContent,
        );
      }
      // Gemmo: one follow-up if the final answer cites files it never
      // opened (the model guessed their contents in evals).
      const followUp = this.citedFilesFollowUpFor(turn, boundedTurns);
      if (followUp) {
        this.citedFilesChecked = true;
        turn = yield* this.sendMessageStream(
          [{ text: followUp }],
          signal,
          prompt_id,
          boundedTurns - 1,
          displayContent,
        );
        return turn;
      }
      if (
        !this.config.getQuotaErrorOccurred() &&
        !this.config.getSkipNextSpeakerCheck()
      ) {
        const nextSpeakerCheck = await checkNextSpeaker(
          this.getChat(),
          this.config.getBaseLlmClient(),
          signal,
          prompt_id,
        );
        logNextSpeakerCheck(
          this.config,
          new NextSpeakerCheckEvent(
            prompt_id,
            turn.finishReason?.toString() || '',
            nextSpeakerCheck?.next_speaker || '',
          ),
        );
        if (nextSpeakerCheck?.next_speaker === 'model') {
          const nextRequest = [{ text: 'Please continue.' }];
          turn = yield* this.sendMessageStream(
            nextRequest,
            signal,
            prompt_id,
            boundedTurns - 1,
            displayContent,
          );
          return turn;
        }
      }
    }
    return turn;
  }

  /**
   * Gemmo: the cited-files follow-up text for a finished turn, or
   * `undefined` when none is due (disabled, already sent this prompt, no
   * turns left, or nothing cited without being opened).
   */
  private citedFilesFollowUpFor(
    turn: Turn,
    boundedTurns: number,
  ): string | undefined {
    if (
      this.citedFilesChecked ||
      boundedTurns <= 1 ||
      !this.promptOpenedFiles ||
      !this.config.getCheckCitedFiles()
    ) {
      return undefined;
    }
    const answer = turn.getResponseText() ?? '';
    if (!answer.trim()) return undefined;
    const files = findCitedUnreadFiles(
      answer,
      this.promptUserText,
      this.promptOpenedFiles,
      this.config.getTargetDir(),
      (p) => this.config.validatePathAccess(p, 'read') === null,
    );
    return files.length ? citedFilesFollowUp(files) : undefined;
  }

  /** Gemmo: one bounded reminder, never in plan/read-only mode or after tools. */
  private requestedFileFollowUpFor(
    turn: Turn,
    boundedTurns: number,
  ): string | undefined {
    if (
      this.requestedFileChecked ||
      this.promptHadToolCalls ||
      boundedTurns <= 1 ||
      this.config.getApprovalMode?.() === ApprovalMode.PLAN ||
      !turn.getResponseText()?.trim()
    )
      return undefined;
    const file = requestedCreationPath(this.promptUserText);
    if (!file) return undefined;
    const tools = this.context.toolRegistry.getFunctionDeclarations();
    if (!tools?.some((tool) => tool.name === WRITE_FILE_TOOL_NAME))
      return undefined;
    return missingRequestedFileFollowUp(
      file,
      this.config.getTargetDir(),
      (absolute) => this.config.validatePathAccess(absolute, 'write') === null,
    );
  }

  /**
   * Gemmo: feeds grep_search results arriving as function responses into
   * the cited-files bookkeeping (see {@link OpenedFiles.recordSearchOutput}).
   * Also tracks read results for unfinished-edit recovery.
   */
  private recordSearchResults(request: PartListUnion): void {
    if (!this.promptOpenedFiles) return;
    const parts = Array.isArray(request) ? request : [request];
    for (const part of parts) {
      if (typeof part === 'string') continue;
      const fr = part.functionResponse;
      // Gemmo: an error (including a rejected read) permanently suppresses
      // unfinished-edit recovery for this prompt. Never retry a denial.
      if (!fr) continue;
      if (
        !fr.name ||
        !INSPECTION_TOOLS.has(fr.name) ||
        !fr.response ||
        fr.response['error'] !== undefined
      )
        this.unfinishedEdit.blocked = true;
      else if (
        fr.name === READ_FILE_TOOL_NAME &&
        fr.response['output'] !== undefined
      )
        this.unfinishedEdit.read = true;
      if (fr.name !== GREP_TOOL_NAME) continue;
      const output = fr.response?.['output'];
      if (typeof output === 'string') {
        this.promptOpenedFiles.recordSearchOutput(output);
      }
    }
  }

  /** Gemmo: share the permission and progress checks for both recovery paths. */
  private pendingEditTarget(turns: number) {
    const state = this.unfinishedEdit;
    if (
      this.requestedFileChecked ||
      turns <= 1 ||
      state.blocked ||
      !state.read ||
      this.config.getApprovalMode?.() === ApprovalMode.PLAN
    )
      return;
    const target =
      requestedEditTarget(state.request) ??
      // No literal file can be named in the reminder, but the request still
      // asks for a change ("the tests are failing, fix the bug in src/"):
      // fall back to the generic announced-edit reminder.
      (requestsChange(state.request) ? { file: '', direct: false } : undefined);
    if (
      !target ||
      (target.file !== '' &&
        this.config.validatePathAccess(
          path.resolve(this.config.getTargetDir(), target.file),
          'write',
        ) !== null) ||
      !this.context.toolRegistry
        .getFunctionDeclarations()
        .some((tool) => tool.name && EDIT_TOOL_NAMES.has(tool.name))
    )
      return undefined;
    return target;
  }

  /** Gemmo: one reminder for an explicit edit request that ended at a promise. */
  private unfinishedEditFollowUpFor(
    turn: Turn,
    turns: number,
  ): string | undefined {
    const answer = turn.getResponseText() ?? '';
    if (
      !answer ||
      /\b(?:not|cannot|can't|unable|denied|approval|permission|confirm|would|could)\b/i.test(
        answer,
      )
    )
      return;
    const target = this.pendingEditTarget(turns);
    if (!target) return;
    if (target.direct && announcesTargetRead(answer, target.file)) {
      const absolute = path.resolve(this.config.getTargetDir(), target.file);
      if (
        this.promptOpenedFiles?.has(absolute) ||
        this.config.validatePathAccess(absolute, 'read') !== null ||
        !this.context.toolRegistry
          .getFunctionDeclarations()
          .some((tool) => tool.name === READ_FILE_TOOL_NAME)
      )
        return;
      return `You announced inspection of the requested edit target \`${target.file}\`, but have not opened it or attempted the edit. Continue using the normal tools and approvals, or explain why you cannot proceed. Do not retry denied actions.`;
    }
    if (
      !/\bI(?:\s+will|'ll)\b[\s\S]{0,160}\b(?:edit|fix|update|change|modify|implement|replace|write|add|create|extend|introduce)\b/i.test(
        answer,
      )
    )
      return;
    return `You announced an edit but have only read files for this request. Continue the requested change using the normal tools and approvals, or explain why you cannot proceed. Do not retry denied actions. Report only work actually completed.`;
  }

  async *sendMessageStream(
    request: PartListUnion,
    signal: AbortSignal,
    prompt_id: string,
    turns: number = MAX_TURNS,
    displayContent?: PartListUnion,
    stopHookActive: boolean = false,
  ): AsyncGenerator<ServerGeminiStreamEvent, Turn> {
    this.config.resetTurn();

    const hooksEnabled = this.config.getEnableHooks();
    const messageBus = this.context.messageBus;

    // Gemmo: per-prompt state of the cited-files check. Tracked by its own
    // id because `lastPromptId` starts as the session id, which the first
    // headless prompt reuses.
    const isNewPrompt = this.citedFilesPromptId !== prompt_id;
    if (isNewPrompt) {
      this.readLedger.clear();
      this.promptBudget?.dispose();
      this.promptBudget = new PromptBudget(
        this.config.getMaxPromptDurationMs?.() ?? 0,
      );
      this.citedFilesPromptId = prompt_id;
      this.promptOpenedFiles = new OpenedFiles(this.config.getTargetDir());
      this.promptUserText = partListUnionToString(request);
      this.citedFilesChecked = false;
      this.promptHadToolCalls = false;
      this.requestedFileChecked = false;
      const firstPart = Array.isArray(request) ? request[0] : request;
      this.unfinishedEdit = {
        request:
          typeof firstPart === 'string' ? firstPart : (firstPart?.text ?? ''),
        read: false,
        blocked: false,
      };
    }
    // Gemmo: retries see the same deadline signal as the main model request.
    const callerSignal = signal;
    if (this.promptBudget)
      signal = AbortSignal.any([signal, this.promptBudget.signal]);
    this.recordSearchResults(request);

    if (this.lastPromptId !== prompt_id) {
      this.loopDetector.reset(prompt_id, partListUnionToString(request));
      this.hookStateMap.delete(this.lastPromptId);
      this.lastPromptId = prompt_id;
      this.currentSequenceModel = null;
    }

    if (hooksEnabled && messageBus) {
      const hookResult = await this.fireBeforeAgentHookSafe(request, prompt_id);
      if (hookResult) {
        if (
          'type' in hookResult &&
          hookResult.type === GeminiEventType.AgentExecutionStopped
        ) {
          // Add user message to history before returning so it's kept in the transcript
          this.getChat().addHistory(createUserContent(request));
          yield hookResult;
          return new Turn(this.getChat(), prompt_id);
        } else if (
          'type' in hookResult &&
          hookResult.type === GeminiEventType.AgentExecutionBlocked
        ) {
          yield hookResult;
          return new Turn(this.getChat(), prompt_id);
        } else if ('additionalContext' in hookResult) {
          const additionalContext = hookResult.additionalContext;
          if (additionalContext) {
            const requestArray = Array.isArray(request) ? request : [request];
            request = [
              ...requestArray,
              { text: `<hook_context>${additionalContext}</hook_context>` },
            ];
          }
        }
      }
    }

    // Gemmo: after hook approval, add task navigation once as separate data.
    // Original user text remains unchanged for recovery/citation checks;
    // attachments and hook context never nominate paths. The tree opt-out
    // suppresses navigation too. Optional metadata errors cannot fail a task.
    if (isNewPrompt && this.config.getIncludeDirectoryTree?.()) {
      const fileService = this.config.getFileService?.();
      if (fileService) {
        try {
          const navigation = await getTaskProjectContext(request, {
            root: this.config.getTargetDir(),
            fileService,
            signal,
            canRead: (absolute) =>
              this.config.validatePathAccess(absolute, 'read') === null,
          });
          if (navigation)
            request = [
              ...(Array.isArray(request) ? request : [request]),
              { text: navigation },
            ];
        } catch (error) {
          debugLogger.debug(
            'Gemmo: task navigation unavailable:',
            getErrorMessage(error),
          );
        }
      }
    }

    const boundedTurns = Math.min(turns, MAX_TURNS);
    let turn = new Turn(this.getChat(), prompt_id);
    let continuationHandled = false;

    try {
      turn = yield* this.processTurn(
        request,
        signal,
        prompt_id,
        boundedTurns,
        displayContent,
      );

      // Fire AfterAgent hook if we have a turn and no pending tools
      if (hooksEnabled && messageBus) {
        const hookOutput = await this.fireAfterAgentHookSafe(
          request,
          prompt_id,
          turn,
          stopHookActive,
        );

        // Cast to AfterAgentHookOutput for access to shouldClearContext()
        const afterAgentOutput = hookOutput as AfterAgentHookOutput | undefined;

        if (afterAgentOutput?.shouldStopExecution()) {
          const contextCleared = afterAgentOutput.shouldClearContext();
          yield {
            type: GeminiEventType.AgentExecutionStopped,
            value: {
              reason: afterAgentOutput.getEffectiveReason(),
              systemMessage: afterAgentOutput.systemMessage,
              contextCleared,
            },
          };
          // Clear context if requested (honor both stop + clear)
          if (contextCleared) {
            await this.resetChat();
          }
          return turn;
        }

        if (afterAgentOutput?.isBlockingDecision()) {
          const continueReason = afterAgentOutput.getEffectiveReason();
          const contextCleared = afterAgentOutput.shouldClearContext();
          yield {
            type: GeminiEventType.AgentExecutionBlocked,
            value: {
              reason: continueReason,
              systemMessage: afterAgentOutput.systemMessage,
              contextCleared,
            },
          };
          // Clear context if requested
          if (contextCleared) {
            await this.resetChat();
          }
          const continueRequest = [{ text: continueReason }];
          // Reset hook state so the continuation fires BeforeAgent fresh
          // and fireAfterAgentHookSafe sees activeCalls=1, not 2.
          const contHookState = this.hookStateMap.get(prompt_id);
          if (contHookState) {
            contHookState.hasFiredBeforeAgent = false;
            contHookState.activeCalls--;
          }
          continuationHandled = true;
          turn = yield* this.sendMessageStream(
            continueRequest,
            signal,
            prompt_id,
            boundedTurns - 1,
            displayContent,
            true, // stopHookActive: signal retry to AfterAgent hooks
          );
        }
      }
    } catch (error) {
      if (this.promptBudget?.expired && !callerSignal.aborted) {
        yield {
          type: GeminiEventType.AgentExecutionStopped,
          value: {
            reason:
              'Stopped: this task exceeded its time budget (setting model.maxRunMinutes).',
          },
        };
        return turn;
      }
      if (signal?.aborted || isAbortError(error)) {
        yield { type: GeminiEventType.UserCancelled };
        return turn;
      }
      throw error;
    } finally {
      if (!continuationHandled && !turn.pendingToolCalls.length)
        this.promptBudget?.dispose();
      if (!continuationHandled) {
        const hookState = this.hookStateMap.get(prompt_id);
        if (hookState) {
          hookState.activeCalls--;
          const isPendingTools =
            turn?.pendingToolCalls && turn.pendingToolCalls.length > 0;
          const isAborted = signal?.aborted;

          if (hookState.activeCalls <= 0) {
            if (!isPendingTools || isAborted) {
              this.hookStateMap.delete(prompt_id);
            }
          }
        }
      }
    }

    return turn;
  }

  async generateContent(
    modelConfigKey: ModelConfigKey,
    contents: Content[],
    abortSignal: AbortSignal,
    role: LlmRole,
  ): Promise<GenerateContentResponse> {
    const desiredModelConfig =
      this.config.modelConfigService.getResolvedConfig(modelConfigKey);
    let {
      model: currentAttemptModel,
      generateContentConfig: currentAttemptGenerateContentConfig,
    } = desiredModelConfig;

    try {
      const userMemory = this.config.getSystemInstructionMemory();
      const systemInstruction = getCoreSystemPrompt(this.config, userMemory);
      const {
        model,
        config: newConfig,
        maxAttempts: availabilityMaxAttempts,
      } = applyModelSelection(this.config, modelConfigKey);
      currentAttemptModel = model;
      if (newConfig) {
        currentAttemptGenerateContentConfig = newConfig;
      }

      // Define callback to refresh context based on currentAttemptModel which might be updated by fallback handler
      const getAvailabilityContext: () => RetryAvailabilityContext | undefined =
        createAvailabilityContextProvider(
          this.config,
          () => currentAttemptModel,
        );

      let initialActiveModel = this.config.getActiveModel();

      const apiCall = () => {
        // AvailabilityService
        const active = this.config.getActiveModel();
        if (active !== initialActiveModel) {
          initialActiveModel = active;
          // Re-resolve config if model changed
          const { model: resolvedModel, generateContentConfig } =
            this.config.modelConfigService.getResolvedConfig({
              ...modelConfigKey,
              model: active,
            });
          currentAttemptModel = resolvedModel;
          currentAttemptGenerateContentConfig = generateContentConfig;
        }

        const requestConfig: GenerateContentConfig = {
          ...currentAttemptGenerateContentConfig,
          abortSignal,
          systemInstruction,
        };

        return this.getContentGeneratorOrFail().generateContent(
          {
            model: currentAttemptModel,
            config: requestConfig,
            contents,
          },
          this.lastPromptId,
          role,
        );
      };
      const onPersistent429Callback = async (
        authType?: string,
        error?: unknown,
      ) =>
        // Pass the captured model to the centralized handler.
        handleFallback(this.config, currentAttemptModel, authType, error);

      const onValidationRequiredCallback = async (
        validationError: ValidationRequiredError,
      ) => {
        // Suppress validation dialog for background calls (e.g. prompt-completion)
        // to prevent the dialog from appearing on startup or during typing.
        if (modelConfigKey.model === 'prompt-completion') {
          throw validationError;
        }

        const handler = this.config.getValidationHandler();
        if (typeof handler !== 'function') {
          throw validationError;
        }
        return handler(
          validationError.validationLink,
          validationError.validationDescription,
          validationError.learnMoreUrl,
        );
      };

      const result = await retryWithBackoff(apiCall, {
        onPersistent429: onPersistent429Callback,
        onValidationRequired: onValidationRequiredCallback,
        authType: this.config.getContentGeneratorConfig()?.authType,
        maxAttempts: availabilityMaxAttempts,
        retryFetchErrors: this.config.getRetryFetchErrors(),
        getAvailabilityContext,
        onRetry: (attempt, error, delayMs) => {
          coreEvents.emitRetryAttempt({
            attempt,
            maxAttempts:
              availabilityMaxAttempts ?? this.config.getMaxAttempts(),
            delayMs,
            error: error instanceof Error ? error.message : String(error),
            model: getDisplayString(currentAttemptModel),
          });
        },
      });

      return result;
    } catch (error: unknown) {
      if (abortSignal.aborted) {
        throw error;
      }

      await reportError(
        error,
        `Error generating content via API with model ${currentAttemptModel}.`,
        {
          requestContents: contents,
          requestConfig: currentAttemptGenerateContentConfig,
        },
        'generateContent-api',
      );
      throw new Error(
        `Failed to generate content with model ${currentAttemptModel}: ${getErrorMessage(error)}`,
      );
    }
  }

  async tryCompressChat(
    prompt_id: string,
    force: boolean = false,
    abortSignal?: AbortSignal,
  ): Promise<ChatCompressionInfo> {
    // If the model is 'auto', we will use a placeholder model to check.
    // Compression occurs before we choose a model, so calling `count_tokens`
    // before the model is chosen would result in an error.
    const model = this._getActiveModelForCurrentTurn();

    const local = getActiveContextWindow() !== undefined;
    const chat = this.getChat();
    const started = performance.now();
    const backingOff = !force && this.hasFailedCompressionAttempt;

    const {
      newHistory,
      info: estimate,
      summaryFailed,
      skipped,
      compactedReads,
    } = await this.compressionService.compress(
      chat,
      prompt_id,
      force,
      model,
      this.config,
      this.hasFailedCompressionAttempt,
      abortSignal,
    );
    let info = estimate;

    // Gemmo: restore fixed costs after the history-only restart or reset.
    // Only scan the prior history if we are actually replacing it.
    const promptOverhead =
      local && newHistory
        ? fixedPromptCost(info.originalTokenCount, chat.getHistory())
        : 0;

    // Gemmo: a failed local summary backs off even if truncation saved no space.
    if (summaryFailed) this.hasFailedCompressionAttempt = true;

    if (
      info.compressionStatus ===
      CompressionStatus.COMPRESSION_FAILED_INFLATED_TOKEN_COUNT
    ) {
      this.hasFailedCompressionAttempt =
        this.hasFailedCompressionAttempt || !force;
    } else if (info.compressionStatus === CompressionStatus.COMPRESSED) {
      if (newHistory) {
        // capture current session data before resetting
        const currentRecordingService =
          this.getChat().getChatRecordingService();
        const conversation = currentRecordingService.getConversation();
        const filePath = currentRecordingService.getConversationFilePath();

        let resumedData: ResumedSessionData | undefined;

        if (conversation && filePath) {
          resumedData = { conversation, filePath };
        }

        this.chat = await this.startChat(newHistory, resumedData);
      }
    } else if (info.compressionStatus === CompressionStatus.CONTENT_TRUNCATED) {
      if (newHistory) {
        // We truncated content to save space, but summarization is still "failed".
        // We update the chat context directly without resetting the failure flag.
        this.getChat().setHistory(newHistory);
        // We don't reset the chat session fully like in COMPRESSED because
        // this is a lighter-weight intervention.
      }
    }

    const applied = info.compressionStatus === CompressionStatus.COMPRESSED;
    const truncated =
      info.compressionStatus === CompressionStatus.CONTENT_TRUNCATED;
    if (newHistory && (applied || truncated)) {
      if (local) {
        const updated = this.getChat();
        const newTokenCount =
          updated.getLastPromptTokenCount() + promptOverhead;
        updated.setPromptTokenCountEstimate(newTokenCount);
        info = { ...info, newTokenCount };
      }
      this.updateTelemetryTokenCount();
    }

    if (local) {
      const failed = !!summaryFailed && !backingOff;
      const consecutive =
        !force && applied && this.previousSummaryPromptId === prompt_id;
      this.previousSummaryPromptId = !force && applied ? prompt_id : undefined;
      if (
        skipped ||
        failed ||
        info.compressionStatus !== CompressionStatus.NOOP
      ) {
        const outcome = skipped ?? CompressionStatus[info.compressionStatus];
        uiTelemetryService.recordOllamaCompression({
          applied,
          truncated,
          compactedReads,
          skipped,
          consecutive,
          summaryFailed: failed || (!applied && !truncated && !skipped),
          estimatedTokensSaved: newHistory
            ? Math.max(0, info.originalTokenCount - info.newTokenCount)
            : 0,
          durationMs: Math.round(performance.now() - started),
        });
        debugLogger.debug(
          `[Local compression] ${outcome} (${force ? 'manual' : 'auto'}): ${info.originalTokenCount} -> ${info.newTokenCount} estimated tokens`,
        );
      }
    }
    return info;
  }

  /**
   * Masks bulky tool outputs to save context window space.
   */
  private async tryMaskToolOutputs(
    history: readonly Content[],
  ): Promise<number> {
    const result = await this.toolOutputMaskingService.mask(
      history,
      this.config,
    );
    if (result.maskedCount > 0) {
      this.getChat().setHistory(result.newHistory);
    }
    return result.tokensSaved;
  }

  /**
   * Handles loop recovery by providing feedback to the model and initiating a new turn.
   */
  private _recoverFromLoop(
    loopResult: { detail?: string },
    signal: AbortSignal,
    prompt_id: string,
    boundedTurns: number,
    displayContent?: PartListUnion,
  ): AsyncGenerator<ServerGeminiStreamEvent, Turn> {
    // Clear the detection flag so the recursive turn can proceed, but the count remains 1.
    this.loopDetector.clearDetection();

    const feedbackText = `System: Potential loop detected. Details: ${loopResult.detail || 'Repetitive patterns identified'}. Please take a step back and confirm you're making forward progress. If not, take a step back, analyze your previous actions and rethink how you're approaching the problem. Avoid repeating the same tool calls or responses without new results.`;

    if (this.config.getDebugMode()) {
      debugLogger.warn(
        'Iterative Loop Recovery: Injecting feedback message to model.',
      );
    }

    const feedback = [{ text: feedbackText }];

    // Recursive call with feedback
    return this.sendMessageStream(
      feedback,
      signal,
      prompt_id,
      boundedTurns - 1,
      displayContent,
    );
  }
}
